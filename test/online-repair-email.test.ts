import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {describe, it} from 'node:test';
import {ObjectId, type GridFSBucketReadStream} from 'mongodb';
import {
  ResendEmailAdapter,
  type ResendEmailPayload,
} from '../src/adapters/resend/email.js';
import type {OnlineRepairRequest} from '../src/models/online-repair-request.js';
import {OnlineRepairEmailService} from '../src/modules/online-repair/email-service.js';

const PDF_LABEL = Buffer.from('%PDF-1.4\nTestlabel');
const FROM_ADDRESS = 'Computer Planet Mainz e.K. <noreply@computer-planet-mainz.de>';
const CONTACT_ADDRESS = 'info@computer-planet-mainz.de';

class EmailRepositoryStub {
  public constructor(public readonly request: OnlineRepairRequest) {}

  public async findByOrderNumber(onlineOrderNumber: string) {
    return this.request.onlineOrderNumber === onlineOrderNumber ? this.request : null;
  }

  public async claimCustomerEmail(id: ObjectId) {
    if (
      !this.request._id.equals(id) ||
      this.request.emailNotification.customer.status !== 'pending'
    ) {
      return null;
    }
    this.request.emailNotification.customer = {status: 'in_progress', attemptedAt: new Date()};
    return this.request;
  }

  public async completeCustomerEmail(id: ObjectId, resendEmailId: string) {
    if (!this.request._id.equals(id)) throw new Error('Unbekannter Auftrag.');
    this.request.emailNotification.customer = {
      status: 'sent',
      resendEmailId,
      sentAt: new Date(),
    };
  }

  public async releaseCustomerEmail(id: ObjectId) {
    if (this.request._id.equals(id)) {
      this.request.emailNotification.customer = {status: 'pending'};
    }
  }

  public async claimInternalEmail(id: ObjectId) {
    if (
      !this.request._id.equals(id) ||
      this.request.emailNotification.internal.status !== 'pending'
    ) {
      return null;
    }
    this.request.emailNotification.internal = {status: 'in_progress', attemptedAt: new Date()};
    return this.request;
  }

  public async completeInternalEmail(id: ObjectId, resendEmailId: string) {
    if (!this.request._id.equals(id)) throw new Error('Unbekannter Auftrag.');
    this.request.emailNotification.internal = {
      status: 'sent',
      resendEmailId,
      sentAt: new Date(),
    };
  }

  public async releaseInternalEmail(id: ObjectId) {
    if (this.request._id.equals(id)) {
      this.request.emailNotification.internal = {status: 'pending'};
    }
  }
}

class ResendSenderStub {
  public readonly sent: Array<{payload: ResendEmailPayload; idempotencyKey: string}> = [];

  public async send(payload: ResendEmailPayload, idempotencyKey: string) {
    this.sent.push({payload, idempotencyKey});
    return {id: `email-${this.sent.length}`};
  }
}

function repairRequest(labelStatus: 'created' | 'manual_required'): OnlineRepairRequest {
  const now = new Date('2026-08-07T08:00:00.000Z');
  return {
    _id: new ObjectId('64b64c000000000000000001'),
    onlineOrderNumber: 'ON-26080001',
    idempotencyKeyHash: 'key-hash',
    submissionFingerprint: 'fingerprint',
    device: {
      type: 'notebook',
      manufacturer: 'Lenovo',
      accessories: {powerSupply: true, bag: false},
    },
    fault: {
      type: 'startet-nicht',
      description: 'Das Gerät startet nicht.',
      photoFileIds: [],
    },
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
    label:
      labelStatus === 'created'
        ? {
            status: 'created',
            fileId: new ObjectId('64b64c000000000000000002'),
            shipmentNumber: '123456789012',
          }
        : {status: 'manual_required'},
    dhlLabelAttempt: {
      status: 'completed',
      attemptCount: 1,
      attemptedAt: now,
      completedAt: now,
    },
    emailNotification: {
      customer: {status: 'pending'},
      internal: {status: 'pending'},
    },
    createdAt: now,
    updatedAt: now,
  };
}

function fixture(labelStatus: 'created' | 'manual_required') {
  const requests = new EmailRepositoryStub(repairRequest(labelStatus));
  const labels = {
    openDownloadStream: () =>
      Readable.from([PDF_LABEL]) as unknown as GridFSBucketReadStream,
  };
  const resend = new ResendSenderStub();
  const service = new OnlineRepairEmailService(
    requests,
    labels,
    resend,
    FROM_ADDRESS,
    CONTACT_ADDRESS,
  );
  return {service, requests, resend};
}

describe('Online-Reparatur-E-Mails', () => {
  it('sendet bei created Kundenmail mit PDF und interne Benachrichtigung', async () => {
    const {service, requests, resend} = fixture('created');

    await service.notify('ON-26080001');
    await service.notify('ON-26080001');

    assert.equal(resend.sent.length, 2);
    const customer = resend.sent.find(({payload}) => payload.to.includes('erika@example.de'))!;
    assert.equal(customer.payload.from, FROM_ADDRESS);
    assert.deepEqual(customer.payload.to, ['erika@example.de']);
    assert.equal(customer.payload.reply_to, CONTACT_ADDRESS);
    assert.match(customer.payload.subject, /ON-26080001/);
    assert.match(customer.payload.text, /123456789012/);
    assert.match(customer.payload.html!, /Vielen Dank — wir haben alles\./);
    assert.match(customer.payload.html!, /Guten Tag Erika Mustermann,/);
    assert.match(customer.payload.html!, /123&nbsp;456&nbsp;789&nbsp;012/);
    assert.match(customer.payload.html!, /Notebook · Lenovo/);
    assert.deepEqual(customer.payload.attachments, [
      {
        filename: 'ON-26080001.pdf',
        content: PDF_LABEL.toString('base64'),
      },
    ]);
    assert.equal(
      customer.idempotencyKey,
      'online-repair/64b64c000000000000000001/customer/created',
    );

    const internal = resend.sent.find(({payload}) => payload.to.includes(CONTACT_ADDRESS))!;
    assert.deepEqual(internal.payload.to, [CONTACT_ADDRESS]);
    assert.equal(internal.payload.reply_to, CONTACT_ADDRESS);
    assert.match(internal.payload.text, /Label erstellt und an den Kunden gesendet/);
    assert.equal('attachments' in internal.payload, false);
    assert.equal(
      internal.idempotencyKey,
      'online-repair/64b64c000000000000000001/internal/created',
    );
    assert.equal(requests.request.emailNotification.customer.status, 'sent');
    assert.equal(requests.request.emailNotification.internal.status, 'sent');
  });

  it('sendet bei manual_required den Nachreichhinweis und eine klare interne Aufgabe', async () => {
    const {service, resend} = fixture('manual_required');

    await service.notify('ON-26080001');

    assert.equal(resend.sent.length, 2);
    const customer = resend.sent.find(({payload}) => payload.to.includes('erika@example.de'))!;
    assert.deepEqual(customer.payload.to, ['erika@example.de']);
    assert.match(customer.payload.text, /kurzfristig per E-Mail nachgereicht/);
    assert.match(customer.payload.html!, /wird nachgereicht/);
    assert.match(customer.payload.html!, /Eingegangen — Label folgt/);
    assert.equal('attachments' in customer.payload, false);

    const internal = resend.sent.find(({payload}) => payload.to.includes(CONTACT_ADDRESS))!;
    assert.deepEqual(internal.payload.to, [CONTACT_ADDRESS]);
    assert.match(internal.payload.subject, /AKTION ERFORDERLICH/);
    assert.match(
      internal.payload.text,
      /DHL-Retourenlabel manuell erzeugen und dem Kunden per E-Mail senden/,
    );
    assert.match(internal.payload.text, /erika@example\.de/);
  });

  it('übergibt Payload und Idempotency-Key korrekt an die Resend-API', async () => {
    let requestUrl: string | URL | Request | undefined;
    let requestInit: RequestInit | undefined;
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      requestUrl = input;
      requestInit = init;
      return new Response(JSON.stringify({id: 'resend-email-id'}), {
        status: 200,
        headers: {'Content-Type': 'application/json'},
      });
    }) as typeof fetch;
    const adapter = new ResendEmailAdapter(
      {
        apiKey: 'test-resend-key',
        fromAddress: 'noreply@computer-planet-mainz.de',
        contactAddress: 'info@computer-planet-mainz.de',
      },
      fetcher,
    );
    const payload: ResendEmailPayload = {
      from: 'noreply@computer-planet-mainz.de',
      to: ['erika@example.de'],
      reply_to: 'info@computer-planet-mainz.de',
      subject: 'Test',
      text: 'Testnachricht',
    };

    const result = await adapter.send(payload, 'online-repair/test/customer/created');

    assert.equal(requestUrl, 'https://api.resend.com/emails');
    assert.equal(requestInit?.method, 'POST');
    const headers = new Headers(requestInit?.headers);
    assert.equal(headers.get('Authorization'), 'Bearer test-resend-key');
    assert.equal(headers.get('Idempotency-Key'), 'online-repair/test/customer/created');
    assert.deepEqual(JSON.parse(String(requestInit?.body)), payload);
    assert.deepEqual(result, {id: 'resend-email-id'});
  });
});
