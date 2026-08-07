import {MongoServerError, ObjectId, type Collection, type Db} from 'mongodb';
import type {
  CreateOnlineRepairRequest,
  OnlineRepairLabel,
  OnlineRepairRequest,
} from '../../models/online-repair-request.js';
import type {Counter} from '../../models/counter.js';
import {OnlineRepairCounterRepository} from '../../repositories/online-repair-counter-repository.js';

export const ONLINE_REPAIR_REQUESTS_COLLECTION = 'online-repair-requests';
export const COUNTERS_COLLECTION = 'counters';

export interface IdempotentCreateResult {
  request: OnlineRepairRequest;
  created: boolean;
}

export class IdempotencyKeyConflictError extends Error {
  public constructor() {
    super('Der Idempotency-Key wurde bereits für andere Auftragsdaten verwendet.');
    this.name = 'IdempotencyKeyConflictError';
  }
}

export class OnlineRepairRequestRepository {
  private readonly requests: Collection<OnlineRepairRequest>;
  private readonly counters: OnlineRepairCounterRepository;

  public constructor(db: Db) {
    this.requests = db.collection<OnlineRepairRequest>(ONLINE_REPAIR_REQUESTS_COLLECTION);
    this.counters = new OnlineRepairCounterRepository(db.collection<Counter>(COUNTERS_COLLECTION));
  }

  public async createIdempotent(
    input: CreateOnlineRepairRequest,
    idempotencyKeyHash: string,
    submissionFingerprint: string,
  ): Promise<IdempotentCreateResult> {
    const existing = await this.requests.findOne({idempotencyKeyHash});
    if (existing) {
      if (existing.submissionFingerprint !== submissionFingerprint) {
        throw new IdempotencyKeyConflictError();
      }
      return {request: existing, created: false};
    }

    const now = new Date();
    const onlineOrderNumber = await this.counters.nextOrderNumber(now);
    const request: OnlineRepairRequest = {
      ...input,
      _id: new ObjectId(),
      onlineOrderNumber,
      idempotencyKeyHash,
      submissionFingerprint,
      dhlLabelAttempt: {status: 'pending', attemptCount: 0},
      emailNotification: {
        customer: {status: 'pending'},
        internal: {status: 'pending'},
      },
      createdAt: now,
      updatedAt: now,
    };

    try {
      await this.requests.insertOne(request);
      return {request, created: true};
    } catch (error: unknown) {
      if (error instanceof MongoServerError && error.code === 11_000) {
        const concurrent = await this.requests.findOne({idempotencyKeyHash});
        if (concurrent) {
          if (concurrent.submissionFingerprint !== submissionFingerprint) {
            throw new IdempotencyKeyConflictError();
          }
          return {request: concurrent, created: false};
        }
      }
      throw error;
    }
  }

  public findById(id: ObjectId): Promise<OnlineRepairRequest | null> {
    return this.requests.findOne({_id: id});
  }

  public findByOrderNumber(onlineOrderNumber: string): Promise<OnlineRepairRequest | null> {
    return this.requests.findOne({onlineOrderNumber});
  }

  public setLabel(id: ObjectId, label: OnlineRepairLabel): Promise<OnlineRepairRequest | null> {
    return this.requests.findOneAndUpdate(
      {_id: id},
      {$set: {label, updatedAt: new Date()}},
      {returnDocument: 'after'},
    );
  }

  public claimDhlLabelAttempt(id: ObjectId): Promise<OnlineRepairRequest | null> {
    const now = new Date();
    return this.requests.findOneAndUpdate(
      {_id: id, 'dhlLabelAttempt.status': 'pending'},
      {
        $set: {
          'dhlLabelAttempt.status': 'in_progress',
          'dhlLabelAttempt.attemptedAt': now,
          updatedAt: now,
        },
        $inc: {'dhlLabelAttempt.attemptCount': 1},
      },
      {returnDocument: 'after'},
    );
  }

  public completeDhlLabelAttempt(
    id: ObjectId,
    label: OnlineRepairLabel,
  ): Promise<OnlineRepairRequest | null> {
    const now = new Date();
    return this.requests.findOneAndUpdate(
      {_id: id, 'dhlLabelAttempt.status': 'in_progress'},
      {
        $set: {
          label,
          'dhlLabelAttempt.status': 'completed',
          'dhlLabelAttempt.completedAt': now,
          updatedAt: now,
        },
      },
      {returnDocument: 'after'},
    );
  }

  public addPhotoFile(
    id: ObjectId,
    photoFileId: ObjectId,
  ): Promise<OnlineRepairRequest | null> {
    return this.requests.findOneAndUpdate(
      {_id: id},
      {
        $addToSet: {'fault.photoFileIds': photoFileId},
        $set: {updatedAt: new Date()},
      },
      {returnDocument: 'after'},
    );
  }

  public setPhotoFiles(
    id: ObjectId,
    photoFileIds: ObjectId[],
  ): Promise<OnlineRepairRequest | null> {
    return this.requests.findOneAndUpdate(
      {_id: id},
      {
        $set: {
          'fault.photoFileIds': photoFileIds,
          updatedAt: new Date(),
        },
      },
      {returnDocument: 'after'},
    );
  }

  public removePhotoFile(
    id: ObjectId,
    photoFileId: ObjectId,
  ): Promise<OnlineRepairRequest | null> {
    return this.requests.findOneAndUpdate(
      {_id: id},
      {
        $pull: {'fault.photoFileIds': photoFileId},
        $set: {updatedAt: new Date()},
      },
      {returnDocument: 'after'},
    );
  }

  public async delete(id: ObjectId): Promise<void> {
    await this.requests.deleteOne({_id: id});
  }

  public claimCustomerEmail(id: ObjectId): Promise<OnlineRepairRequest | null> {
    const now = new Date();
    return this.requests.findOneAndUpdate(
      {_id: id, 'emailNotification.customer.status': 'pending'},
      {
        $set: {
          'emailNotification.customer': {status: 'in_progress', attemptedAt: now},
          updatedAt: now,
        },
      },
      {returnDocument: 'after'},
    );
  }

  public async completeCustomerEmail(id: ObjectId, resendEmailId: string): Promise<void> {
    const now = new Date();
    const result = await this.requests.updateOne(
      {_id: id, 'emailNotification.customer.status': 'in_progress'},
      {
        $set: {
          'emailNotification.customer': {status: 'sent', resendEmailId, sentAt: now},
          updatedAt: now,
        },
      },
    );
    if (result.modifiedCount !== 1) {
      throw new Error('Der Kunden-E-Mail-Status konnte nicht gespeichert werden.');
    }
  }

  public async releaseCustomerEmail(id: ObjectId): Promise<void> {
    await this.requests.updateOne(
      {_id: id, 'emailNotification.customer.status': 'in_progress'},
      {
        $set: {
          'emailNotification.customer': {status: 'pending'},
          updatedAt: new Date(),
        },
      },
    );
  }

  public claimInternalEmail(id: ObjectId): Promise<OnlineRepairRequest | null> {
    const now = new Date();
    return this.requests.findOneAndUpdate(
      {_id: id, 'emailNotification.internal.status': 'pending'},
      {
        $set: {
          'emailNotification.internal': {status: 'in_progress', attemptedAt: now},
          updatedAt: now,
        },
      },
      {returnDocument: 'after'},
    );
  }

  public async completeInternalEmail(id: ObjectId, resendEmailId: string): Promise<void> {
    const now = new Date();
    const result = await this.requests.updateOne(
      {_id: id, 'emailNotification.internal.status': 'in_progress'},
      {
        $set: {
          'emailNotification.internal': {status: 'sent', resendEmailId, sentAt: now},
          updatedAt: now,
        },
      },
    );
    if (result.modifiedCount !== 1) {
      throw new Error('Der interne E-Mail-Status konnte nicht gespeichert werden.');
    }
  }

  public async releaseInternalEmail(id: ObjectId): Promise<void> {
    await this.requests.updateOne(
      {_id: id, 'emailNotification.internal.status': 'in_progress'},
      {
        $set: {
          'emailNotification.internal': {status: 'pending'},
          updatedAt: new Date(),
        },
      },
    );
  }
}
