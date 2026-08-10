import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import type {Request, Response} from 'express';
import type {GridFSBucketReadStream, ObjectId} from 'mongodb';
import type {CreateParcelDeReturnResult} from '../../adapters/dhl/parcel-de-returns.js';
import type {
  CreateOnlineRepairRequest,
  OnlineRepairLabel,
  OnlineRepairRequest,
} from '../../models/online-repair-request.js';
import type {OnlineRepairFileUpload} from '../../repositories/online-repair-file-repositories.js';
import {logger} from '../../helpers/logging/logger.js';
import {
  IdempotencyKeyConflictError,
  type IdempotentCreateResult,
} from './repository.js';
import {
  validateOnlineRepairRequest,
  type UploadedPhoto,
  type ValidatedOnlineRepairRequest,
} from '../../validation/online-repair-request.js';

const MANUAL_LABEL_MESSAGE = 'Das Label wird per E-Mail nachgereicht.';
const CREATED_LABEL_MESSAGE = 'Das Label wurde erstellt.';
const PROCESSING_MESSAGE = 'Der Auftrag wird bereits verarbeitet.';

export interface SubmissionPhoto {
  filename: string;
  contentType: string;
  buffer: Buffer;
}

export interface OnlineRepairWorkflowInput {
  idempotencyKey: string;
  request: ValidatedOnlineRepairRequest;
  photos: SubmissionPhoto[];
}

interface WorkflowRequestRepository {
  createIdempotent(
    input: CreateOnlineRepairRequest,
    idempotencyKeyHash: string,
    submissionFingerprint: string,
  ): Promise<IdempotentCreateResult>;
  setPhotoFiles(id: ObjectId, photoFileIds: ObjectId[]): Promise<OnlineRepairRequest | null>;
  claimDhlLabelAttempt(id: ObjectId): Promise<OnlineRepairRequest | null>;
  completeDhlLabelAttempt(
    id: ObjectId,
    label: OnlineRepairLabel,
  ): Promise<OnlineRepairRequest | null>;
  delete(id: ObjectId): Promise<void>;
}

interface WorkflowPhotoStorage {
  upload(input: OnlineRepairFileUpload): Promise<ObjectId>;
  delete(fileId: ObjectId): Promise<void>;
}

interface WorkflowDhlReturnsAdapter {
  createReturn(input: {
    onlineOrderNumber: string;
    shipper: {
      firstName: string;
      lastName: string;
      company?: string;
      street: string;
      houseNumber: string;
      postalCode: string;
      city: string;
      email?: string;
      phone?: string;
      countryCode: 'DE';
    };
  }): Promise<CreateParcelDeReturnResult>;
}

interface WorkflowResultBase {
  onlineOrderNumber: string;
  replayed: boolean;
  message: string;
}

export interface CreatedWorkflowResult extends WorkflowResultBase {
  labelStatus: 'created';
  shipmentNumber: string;
  labelReference: ObjectId;
}

export interface ManualWorkflowResult extends WorkflowResultBase {
  labelStatus: 'manual_required';
}

export interface ProcessingWorkflowResult extends WorkflowResultBase {
  labelStatus: 'processing';
}

export type OnlineRepairWorkflowResult =
  | CreatedWorkflowResult
  | ManualWorkflowResult
  | ProcessingWorkflowResult;

interface ActiveSubmission {
  fingerprint: string;
  promise: Promise<OnlineRepairWorkflowResult>;
}

export class OnlineRepairSubmissionWorkflow {
  private readonly activeSubmissions = new Map<string, ActiveSubmission>();

  public constructor(
    private readonly requests: WorkflowRequestRepository,
    private readonly photos: WorkflowPhotoStorage,
    private readonly dhlReturns: WorkflowDhlReturnsAdapter,
  ) {}

  public async submit(input: OnlineRepairWorkflowInput): Promise<OnlineRepairWorkflowResult> {
    const idempotencyKeyHash = sha256(input.idempotencyKey);
    const fingerprint = submissionFingerprint(input.request, input.photos);
    const active = this.activeSubmissions.get(idempotencyKeyHash);

    if (active) {
      if (active.fingerprint !== fingerprint) throw new IdempotencyKeyConflictError();
      return markReplayed(await active.promise);
    }

    const promise = this.execute(input, idempotencyKeyHash, fingerprint);
    this.activeSubmissions.set(idempotencyKeyHash, {fingerprint, promise});

    try {
      return await promise;
    } finally {
      this.activeSubmissions.delete(idempotencyKeyHash);
    }
  }

  private async execute(
    input: OnlineRepairWorkflowInput,
    idempotencyKeyHash: string,
    fingerprint: string,
  ): Promise<OnlineRepairWorkflowResult> {
    const createInput: CreateOnlineRepairRequest = {
      ...input.request,
      fault: {...input.request.fault, photoFileIds: []},
      label: {status: 'manual_required'},
    };
    const created = await this.requests.createIdempotent(
      createInput,
      idempotencyKeyHash,
      fingerprint,
    );

    if (!created.created) return resultFromExisting(created.request);

    const photoFileIds: ObjectId[] = [];
    try {
      for (const photo of input.photos) {
        photoFileIds.push(
          await this.photos.upload({
            onlineOrderNumber: created.request.onlineOrderNumber,
            filename: photo.filename,
            contentType: photo.contentType,
            source: Readable.from([photo.buffer]),
          }),
        );
      }

      if (photoFileIds.length > 0) {
        const updated = await this.requests.setPhotoFiles(created.request._id, photoFileIds);
        if (!updated) throw new Error('Gespeicherter Reparaturauftrag wurde nicht wiedergefunden.');
      }
    } catch (error: unknown) {
      await Promise.allSettled(photoFileIds.map((fileId) => this.photos.delete(fileId)));
      await this.requests.delete(created.request._id).catch(() => undefined);
      throw error;
    }

    const claimed = await this.requests.claimDhlLabelAttempt(created.request._id);
    if (!claimed) {
      throw new Error('Der DHL-Labelversuch konnte nicht atomar reserviert werden.');
    }

    let dhlResult: CreateParcelDeReturnResult;
    try {
      dhlResult = await this.dhlReturns.createReturn({
        onlineOrderNumber: created.request.onlineOrderNumber,
        shipper: toDhlShipper(input.request),
      });
    } catch {
      const completed = await this.requests.completeDhlLabelAttempt(created.request._id, {
        status: 'manual_required',
      });
      if (!completed) throw new Error('Der manuelle Labelstatus konnte nicht gespeichert werden.');
      return {
        onlineOrderNumber: completed.onlineOrderNumber,
        labelStatus: 'manual_required',
        replayed: false,
        message: MANUAL_LABEL_MESSAGE,
      };
    }

    const completed = await this.requests.completeDhlLabelAttempt(created.request._id, {
      status: 'created',
      fileId: dhlResult.labelReference,
      shipmentNumber: dhlResult.shipmentNumber,
    });
    if (!completed) throw new Error('Der erzeugte Labelstatus konnte nicht gespeichert werden.');

    return {
      onlineOrderNumber: completed.onlineOrderNumber,
      labelStatus: 'created',
      shipmentNumber: dhlResult.shipmentNumber,
      labelReference: dhlResult.labelReference,
      replayed: false,
      message: CREATED_LABEL_MESSAGE,
    };
  }
}

interface OnlineRepairSubmission {
  submit(input: OnlineRepairWorkflowInput): Promise<OnlineRepairWorkflowResult>;
}

interface OnlineRepairRequestReader {
  findByOrderNumber(onlineOrderNumber: string): Promise<OnlineRepairRequest | null>;
}

interface OnlineRepairLabelReader {
  openDownloadStream(
    fileId: NonNullable<OnlineRepairRequest['label']['fileId']>,
  ): GridFSBucketReadStream;
}

interface OnlineRepairNotification {
  notify(onlineOrderNumber: string): Promise<void>;
}

export class OnlineRepairService {
  public constructor(
    private readonly workflow: OnlineRepairSubmission,
    private readonly requests: OnlineRepairRequestReader,
    private readonly labels: OnlineRepairLabelReader,
    private readonly notifications: OnlineRepairNotification,
  ) {}

  public async create(request: Request, response: Response): Promise<void> {
    const files = Array.isArray(request.files) ? request.files : [];
    const body =
      request.body && typeof request.body === 'object'
        ? (request.body as Record<string, unknown>)
        : {};
    const validation = validateOnlineRepairRequest(body, uploadedPhotos(files));

    if (!validation.success) {
      response.status(422).json({error: 'validation_failed', fields: validation.errors});
      return;
    }

    let result: OnlineRepairWorkflowResult;
    try {
      result = await this.workflow.submit({
        idempotencyKey: request.header('idempotency-key')!,
        request: validation.data,
        photos: files.map((file) => ({
          filename: file.originalname,
          contentType: file.mimetype,
          buffer: file.buffer,
        })),
      });
    } catch (error: unknown) {
      if (error instanceof IdempotencyKeyConflictError) {
        logger.warn({err: error}, 'Idempotenzkonflikt bei einer Online-Reparaturanfrage.');
        response.status(409).json({
          error: 'idempotency_conflict',
          message: error.message,
        });
        return;
      }

      logger.error({err: error}, 'Online-Reparaturworkflow konnte nicht abgeschlossen werden.');
      response.status(500).json({
        error: 'internal_error',
        message: 'Der Reparaturauftrag konnte nicht gespeichert werden.',
      });
      return;
    }

    logger.info(
      {
        onlineOrderNumber: result.onlineOrderNumber,
        labelStatus: result.labelStatus,
      },
      'Online-Reparaturworkflow wurde abgeschlossen.',
    );

    if (result.labelStatus !== 'processing') {
      try {
        await this.notifications.notify(result.onlineOrderNumber);
      } catch (error: unknown) {
        logger.warn(
          {
            err: error,
            onlineOrderNumber: result.onlineOrderNumber,
            labelStatus: result.labelStatus,
          },
          'E-Mail-Benachrichtigungen konnten nicht vollständig versendet werden.',
        );
        response.status(502).json({
          error: 'email_delivery_failed',
          onlineOrderNumber: result.onlineOrderNumber,
          labelStatus: result.labelStatus,
          message: 'Der Auftrag wurde gespeichert, aber die E-Mail konnte nicht versendet werden.',
        });
        return;
      }
    }

    response.status(responseStatus(result)).json(toResponseBody(result));
  }

  public async downloadLabel(request: Request, response: Response): Promise<void> {
    const parameter = request.params.onlineOrderNumber;
    const onlineOrderNumber = typeof parameter === 'string' ? parameter : undefined;
    const repairRequest = onlineOrderNumber
      ? await this.requests.findByOrderNumber(onlineOrderNumber)
      : null;

    if (!repairRequest || repairRequest.label.status !== 'created') {
      response.status(404).json({
        error: 'label_not_found',
        message: 'Für diesen Auftrag ist kein direktes Label verfügbar.',
      });
      return;
    }

    response.type('application/pdf');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${repairRequest.onlineOrderNumber}.pdf"`,
    );
    const stream = this.labels.openDownloadStream(repairRequest.label.fileId);
    stream.once('error', () => {
      if (!response.headersSent) {
        response.status(404).json({
          error: 'label_not_found',
          message: 'Das gespeicherte Label wurde nicht gefunden.',
        });
      } else {
        response.destroy();
      }
    });
    stream.pipe(response);
  }
}

function uploadedPhotos(files: Express.Multer.File[]): UploadedPhoto[] {
  return files.map((file) => ({
    originalname: file.originalname,
    mimetype: file.mimetype,
    size: file.size,
    buffer: file.buffer,
  }));
}

function responseStatus(result: OnlineRepairWorkflowResult): number {
  if (result.labelStatus === 'processing') return 202;
  return result.replayed ? 200 : 201;
}

function toResponseBody(result: OnlineRepairWorkflowResult): Record<string, unknown> {
  const base = {
    onlineOrderNumber: result.onlineOrderNumber,
    labelStatus: result.labelStatus,
    message: result.message,
  };

  if (result.labelStatus !== 'created') return base;

  return {
    ...base,
    shipmentNumber: result.shipmentNumber,
    label: {
      reference: result.labelReference.toHexString(),
      contentType: 'application/pdf',
      filename: `${result.onlineOrderNumber}.pdf`,
      downloadUrl: `/online-repair-requests/${result.onlineOrderNumber}/label`,
    },
  };
}

function resultFromExisting(request: OnlineRepairRequest): OnlineRepairWorkflowResult {
  if (request.dhlLabelAttempt.status !== 'completed') {
    return {
      onlineOrderNumber: request.onlineOrderNumber,
      labelStatus: 'processing',
      replayed: true,
      message: PROCESSING_MESSAGE,
    };
  }

  if (request.label.status === 'created') {
    return {
      onlineOrderNumber: request.onlineOrderNumber,
      labelStatus: 'created',
      shipmentNumber: request.label.shipmentNumber,
      labelReference: request.label.fileId,
      replayed: true,
      message: CREATED_LABEL_MESSAGE,
    };
  }

  return {
    onlineOrderNumber: request.onlineOrderNumber,
    labelStatus: 'manual_required',
    replayed: true,
    message: MANUAL_LABEL_MESSAGE,
  };
}

function markReplayed(result: OnlineRepairWorkflowResult): OnlineRepairWorkflowResult {
  return {...result, replayed: true};
}

function toDhlShipper(request: ValidatedOnlineRepairRequest) {
  const contact = request.contact;
  return {
    firstName: contact.firstName,
    lastName: contact.lastName,
    ...(contact.company ? {company: contact.company} : {}),
    street: contact.address.street,
    houseNumber: contact.address.houseNumber,
    postalCode: contact.address.postalCode,
    city: contact.address.city,
    email: contact.email,
    phone: contact.phone,
    countryCode: 'DE' as const,
  };
}

function submissionFingerprint(
  request: ValidatedOnlineRepairRequest,
  photos: SubmissionPhoto[],
): string {
  const hash = createHash('sha256');
  hash.update(JSON.stringify(request));
  for (const photo of photos) {
    hash.update('\0');
    hash.update(photo.filename);
    hash.update('\0');
    hash.update(photo.contentType);
    hash.update('\0');
    hash.update(photo.buffer);
  }
  return hash.digest('hex');
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
