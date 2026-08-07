import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {ObjectId} from 'mongodb';
import type {
  CreateOnlineRepairRequest,
  OnlineRepairLabel,
  OnlineRepairRequest,
} from '../src/models/online-repair-request.js';
import type {OnlineRepairFileUpload} from '../src/repositories/online-repair-file-repositories.js';
import type {IdempotentCreateResult} from '../src/modules/online-repair/repository.js';
import {OnlineRepairSubmissionWorkflow} from '../src/modules/online-repair/service.js';
import type {ValidatedOnlineRepairRequest} from '../src/validation/online-repair-request.js';

const IDEMPOTENCY_KEY = 'repair-form-123';

function validatedRequest(): ValidatedOnlineRepairRequest {
  return {
    device: {
      type: 'notebook',
      manufacturer: 'Lenovo',
      accessories: {powerSupply: true, bag: false},
    },
    fault: {type: 'startet-nicht', description: 'Das Gerät startet nicht.'},
    contact: {
      firstName: 'Erika',
      lastName: 'Mustermann',
      address: {
        street: 'Musterstraße',
        houseNumber: '12a',
        postalCode: '55116',
        city: 'Mainz',
        countryCode: 'DE',
      },
      phone: '+49 6131 123456',
      email: 'erika@example.de',
    },
    shippingMethod: 'dhl',
  };
}

class RequestRepositoryStub {
  public request: OnlineRepairRequest | undefined;
  public createCalls = 0;

  public constructor(private readonly events: string[]) {}

  public async createIdempotent(
    input: CreateOnlineRepairRequest,
    idempotencyKeyHash: string,
    submissionFingerprint: string,
  ): Promise<IdempotentCreateResult> {
    this.createCalls += 1;
    if (this.request) return {request: this.request, created: false};

    this.events.push('order_saved');
    this.request = {
      ...input,
      _id: new ObjectId(),
      onlineOrderNumber: 'ON-26080001',
      idempotencyKeyHash,
      submissionFingerprint,
      dhlLabelAttempt: {status: 'pending', attemptCount: 0},
      emailNotification: {
        customer: {status: 'pending'},
        internal: {status: 'pending'},
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    return {request: this.request, created: true};
  }

  public async setPhotoFiles(
    id: ObjectId,
    photoFileIds: ObjectId[],
  ): Promise<OnlineRepairRequest | null> {
    if (!this.request || !this.request._id.equals(id)) return null;
    this.events.push('photos_saved');
    this.request.fault.photoFileIds = photoFileIds;
    return this.request;
  }

  public async claimDhlLabelAttempt(id: ObjectId): Promise<OnlineRepairRequest | null> {
    if (
      !this.request ||
      !this.request._id.equals(id) ||
      this.request.dhlLabelAttempt.status !== 'pending'
    ) {
      return null;
    }
    this.events.push('dhl_claimed');
    this.request.dhlLabelAttempt = {
      status: 'in_progress',
      attemptCount: 1,
      attemptedAt: new Date(),
    };
    return this.request;
  }

  public async completeDhlLabelAttempt(
    id: ObjectId,
    label: OnlineRepairLabel,
  ): Promise<OnlineRepairRequest | null> {
    if (
      !this.request ||
      !this.request._id.equals(id) ||
      this.request.dhlLabelAttempt.status !== 'in_progress'
    ) {
      return null;
    }
    this.events.push('dhl_completed');
    this.request.label = label;
    this.request.dhlLabelAttempt = {
      ...this.request.dhlLabelAttempt,
      status: 'completed',
      completedAt: new Date(),
    };
    return this.request;
  }

  public async delete(id: ObjectId): Promise<void> {
    if (this.request?._id.equals(id)) this.request = undefined;
  }
}

class PhotoStorageStub {
  public uploadCalls = 0;

  public constructor(private readonly events: string[]) {}

  public async upload(_input: OnlineRepairFileUpload): Promise<ObjectId> {
    this.uploadCalls += 1;
    this.events.push('photo_saved');
    return new ObjectId();
  }

  public async delete(): Promise<void> {}
}

class DhlReturnsStub {
  public calls = 0;
  public readonly labelReference = new ObjectId();

  public constructor(
    private readonly events: string[],
    private readonly fails: boolean = false,
  ) {}

  public async createReturn() {
    this.calls += 1;
    this.events.push('dhl_called');
    if (this.fails) throw new Error('DHL nicht erreichbar');
    return {shipmentNumber: '123456789012', labelReference: this.labelReference};
  }
}

function workflowFixture(fails: boolean = false) {
  const events: string[] = [];
  const requests = new RequestRepositoryStub(events);
  const photos = new PhotoStorageStub(events);
  const dhl = new DhlReturnsStub(events, fails);
  const workflow = new OnlineRepairSubmissionWorkflow(requests, photos, dhl);
  const input = {
    idempotencyKey: IDEMPOTENCY_KEY,
    request: validatedRequest(),
    photos: [
      {
        filename: 'schaden.jpg',
        contentType: 'image/jpeg',
        buffer: Buffer.from([0xff, 0xd8, 0xff, 0x00]),
      },
    ],
  };
  return {workflow, input, events, requests, photos, dhl};
}

describe('Online-Reparaturworkflow', () => {
  it('speichert Auftrag und Fotos vor genau einem erfolgreichen DHL-Versuch', async () => {
    const fixture = workflowFixture();

    const result = await fixture.workflow.submit(fixture.input);

    assert.equal(result.labelStatus, 'created');
    assert.equal(fixture.dhl.calls, 1);
    assert.deepEqual(fixture.events, [
      'order_saved',
      'photo_saved',
      'photos_saved',
      'dhl_claimed',
      'dhl_called',
      'dhl_completed',
    ]);
    assert.equal(fixture.requests.request?.label.status, 'created');
    if (fixture.requests.request?.label.status === 'created') {
      assert.equal(fixture.requests.request.label.shipmentNumber, '123456789012');
      assert.equal(
        fixture.requests.request.label.fileId.equals(fixture.dhl.labelReference),
        true,
      );
    }
  });

  it('erzeugt bei doppelter Formularübermittlung kein zweites Label', async () => {
    const fixture = workflowFixture();

    const [first, concurrentReplay] = await Promise.all([
      fixture.workflow.submit(fixture.input),
      fixture.workflow.submit(fixture.input),
    ]);
    const laterReplay = await fixture.workflow.submit(fixture.input);

    assert.equal(first.labelStatus, 'created');
    assert.equal(concurrentReplay.labelStatus, 'created');
    assert.equal(laterReplay.labelStatus, 'created');
    assert.equal(first.replayed, false);
    assert.equal(concurrentReplay.replayed, true);
    assert.equal(laterReplay.replayed, true);
    assert.equal(fixture.dhl.calls, 1);
    assert.equal(fixture.photos.uploadCalls, 1);
  });

  it('setzt bei einem DHL-Fehler manual_required und versucht nicht erneut', async () => {
    const fixture = workflowFixture(true);

    const first = await fixture.workflow.submit(fixture.input);
    const replay = await fixture.workflow.submit(fixture.input);

    assert.deepEqual(first, {
      onlineOrderNumber: 'ON-26080001',
      labelStatus: 'manual_required',
      replayed: false,
      message: 'Das Label wird per E-Mail nachgereicht.',
    });
    assert.equal(replay.labelStatus, 'manual_required');
    assert.equal(replay.replayed, true);
    assert.equal(fixture.dhl.calls, 1);
    assert.equal(fixture.requests.request?.dhlLabelAttempt.attemptCount, 1);
    assert.equal(fixture.requests.request?.label.status, 'manual_required');
  });
});
