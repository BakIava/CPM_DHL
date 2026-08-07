import type {GridFSBucketReadStream, ObjectId} from 'mongodb';
import type {
  ResendEmailPayload,
  SendResendEmailResult,
} from '../../adapters/resend/email.js';
import type {OnlineRepairRequest} from '../../models/online-repair-request.js';

// const FROM_ADDRESS = 'noreply@computer-planet-mainz.de';
const FROM_ADDRESS = 'Computer Planet Mainz e.K. <noreply@send.biteria.de>';
// const CONTACT_ADDRESS = 'info@computer-planet-mainz.de';
const CONTACT_ADDRESS = 'halit-saygili@hotmail.de';

interface OnlineRepairEmailRepository {
  findByOrderNumber(onlineOrderNumber: string): Promise<OnlineRepairRequest | null>;
  claimCustomerEmail(id: ObjectId): Promise<OnlineRepairRequest | null>;
  completeCustomerEmail(id: ObjectId, resendEmailId: string): Promise<void>;
  releaseCustomerEmail(id: ObjectId): Promise<void>;
  claimInternalEmail(id: ObjectId): Promise<OnlineRepairRequest | null>;
  completeInternalEmail(id: ObjectId, resendEmailId: string): Promise<void>;
  releaseInternalEmail(id: ObjectId): Promise<void>;
}

interface OnlineRepairLabelReader {
  openDownloadStream(fileId: ObjectId): GridFSBucketReadStream;
}

interface ResendEmailSender {
  send(payload: ResendEmailPayload, idempotencyKey: string): Promise<SendResendEmailResult>;
}

export class OnlineRepairEmailService {
  private readonly activeNotifications = new Map<string, Promise<void>>();

  public constructor(
    private readonly requests: OnlineRepairEmailRepository,
    private readonly labels: OnlineRepairLabelReader,
    private readonly resend: ResendEmailSender,
  ) {}

  public async notify(onlineOrderNumber: string): Promise<void> {
    const active = this.activeNotifications.get(onlineOrderNumber);
    if (active) return active;

    const notification = this.sendNotifications(onlineOrderNumber);
    this.activeNotifications.set(onlineOrderNumber, notification);
    try {
      await notification;
    } finally {
      this.activeNotifications.delete(onlineOrderNumber);
    }
  }

  private async sendNotifications(onlineOrderNumber: string): Promise<void> {
    const repairRequest = await this.requests.findByOrderNumber(onlineOrderNumber);
    if (!repairRequest || repairRequest.dhlLabelAttempt.status !== 'completed') {
      throw new Error('Für den E-Mail-Versand liegt kein abgeschlossener Reparaturauftrag vor.');
    }

    const deliveries = await Promise.allSettled([
      this.sendCustomerEmail(repairRequest),
      this.sendInternalEmail(repairRequest),
    ]);
    const failed = deliveries.find(
      (delivery): delivery is PromiseRejectedResult => delivery.status === 'rejected',
    );
    if (failed) throw failed.reason;
  }

  private async sendCustomerEmail(repairRequest: OnlineRepairRequest): Promise<void> {
    const claimed = await this.requests.claimCustomerEmail(repairRequest._id);
    if (!claimed) return;

    try {
      const payload = await this.customerPayload(claimed);
      const result = await this.resend.send(
        payload,
        emailIdempotencyKey(claimed, 'customer'),
      );
      await this.requests.completeCustomerEmail(claimed._id, result.id);
    } catch (error: unknown) {
      await this.requests.releaseCustomerEmail(claimed._id).catch(() => undefined);
      throw error;
    }
  }

  private async sendInternalEmail(repairRequest: OnlineRepairRequest): Promise<void> {
    const claimed = await this.requests.claimInternalEmail(repairRequest._id);
    if (!claimed) return;

    try {
      const result = await this.resend.send(
        internalPayload(claimed),
        emailIdempotencyKey(claimed, 'internal'),
      );
      await this.requests.completeInternalEmail(claimed._id, result.id);
    } catch (error: unknown) {
      await this.requests.releaseInternalEmail(claimed._id).catch(() => undefined);
      throw error;
    }
  }

  private async customerPayload(repairRequest: OnlineRepairRequest): Promise<ResendEmailPayload> {
    const greeting = `Guten Tag ${repairRequest.contact.firstName} ${repairRequest.contact.lastName},`;
    const common = {
      from: FROM_ADDRESS,
      to: [repairRequest.contact.email],
      reply_to: CONTACT_ADDRESS,
    };

    if (repairRequest.label.status === 'manual_required') {
      return {
        ...common,
        subject: `Ihr Retourenlabel zum Reparaturauftrag ${repairRequest.onlineOrderNumber}`,
        text: [
          greeting,
          '',
          `vielen Dank für Ihren Reparaturauftrag ${repairRequest.onlineOrderNumber}.`,
          'Ihr DHL-Retourenlabel wird kurzfristig per E-Mail nachgereicht.',
          '',
          'Bei Rückfragen antworten Sie bitte auf diese E-Mail.',
          '',
          'Computer Planet Mainz',
        ].join('\n'),
      };
    }

    const label = await streamToBuffer(this.labels.openDownloadStream(repairRequest.label.fileId));
    return {
      ...common,
      subject: `Ihr DHL-Retourenlabel zum Reparaturauftrag ${repairRequest.onlineOrderNumber}`,
      text: [
        greeting,
        '',
        `vielen Dank für Ihren Reparaturauftrag ${repairRequest.onlineOrderNumber}.`,
        'Ihr DHL-Retourenlabel finden Sie als PDF im Anhang.',
        `Sendungsnummer: ${repairRequest.label.shipmentNumber}`,
        '',
        'Bei Rückfragen antworten Sie bitte auf diese E-Mail.',
        '',
        'Computer Planet Mainz',
      ].join('\n'),
      attachments: [
        {
          filename: `${repairRequest.onlineOrderNumber}.pdf`,
          content: label.toString('base64'),
        },
      ],
    };
  }
}

function internalPayload(repairRequest: OnlineRepairRequest): ResendEmailPayload {
  const common = {
    from: FROM_ADDRESS,
    to: [CONTACT_ADDRESS],
    reply_to: CONTACT_ADDRESS,
  };
  const customer = `${repairRequest.contact.firstName} ${repairRequest.contact.lastName}`;

  if (repairRequest.label.status === 'manual_required') {
    return {
      ...common,
      subject: `[AKTION ERFORDERLICH] Retourenlabel manuell erzeugen – ${repairRequest.onlineOrderNumber}`,
      text: [
        `Für den Online-Reparaturauftrag ${repairRequest.onlineOrderNumber} konnte kein DHL-Label automatisch erzeugt werden.`,
        '',
        'Bitte das DHL-Retourenlabel manuell erzeugen und dem Kunden per E-Mail senden.',
        `Kunde: ${customer}`,
        `Kunden-E-Mail: ${repairRequest.contact.email}`,
      ].join('\n'),
    };
  }

  return {
    ...common,
    subject: `Online-Reparaturauftrag ${repairRequest.onlineOrderNumber}: DHL-Label erstellt`,
    text: [
      `Für den Online-Reparaturauftrag ${repairRequest.onlineOrderNumber} wurde das DHL-Label erstellt und an den Kunden gesendet.`,
      '',
      `Kunde: ${customer}`,
      `Kunden-E-Mail: ${repairRequest.contact.email}`,
      `Sendungsnummer: ${repairRequest.label.shipmentNumber}`,
    ].join('\n'),
  };
}

function emailIdempotencyKey(
  repairRequest: OnlineRepairRequest,
  recipient: 'customer' | 'internal',
): string {
  return `online-repair/${repairRequest.onlineOrderNumber}/${recipient}/${repairRequest.label.status}`;
}

async function streamToBuffer(stream: GridFSBucketReadStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
