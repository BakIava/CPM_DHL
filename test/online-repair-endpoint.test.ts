import {Readable} from 'node:stream';
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import request from 'supertest';
import {ObjectId, type GridFSBucketReadStream} from 'mongodb';
import {createApp} from '../src/app.js';
import type {
  OnlineRepairWorkflowInput,
  OnlineRepairWorkflowResult,
} from '../src/modules/online-repair/service.js';
import {OnlineRepairService} from '../src/modules/online-repair/service.js';

const API_KEY = 'test-shop-api-key';
const IDEMPOTENCY_KEY = 'repair-submit-123';

class WorkflowStub {
  public input: OnlineRepairWorkflowInput | undefined;
  public result: OnlineRepairWorkflowResult = {
    onlineOrderNumber: 'ON-26080001',
    labelStatus: 'created',
    shipmentNumber: '123456789012',
    labelReference: new ObjectId('64b64c000000000000000001'),
    replayed: false,
    message: 'Das Label wurde erstellt.',
  };

  public async submit(input: OnlineRepairWorkflowInput): Promise<OnlineRepairWorkflowResult> {
    this.input = input;
    return this.result;
  }
}

function testApp(workflow = new WorkflowStub()) {
  const requests = {findByOrderNumber: async () => null};
  const labels = {
    openDownloadStream: () => Readable.from([]) as unknown as GridFSBucketReadStream,
  };
  const notifications = {notify: async () => undefined};
  const service = new OnlineRepairService(workflow, requests, labels, notifications);

  return {
    app: createApp({
      onlineRepair: {
        apiKey: API_KEY,
        service,
      },
    }),
    workflow,
  };
}

function validRequest(app: ReturnType<typeof createApp>, postalCode: string = '55116') {
  return request(app)
    .post('/online-repair-requests')
    .set('Authorization', `Bearer ${API_KEY}`)
    .set('Idempotency-Key', IDEMPOTENCY_KEY)
    .field('device', 'notebook')
    .field('hersteller', 'Lenovo')
    .field('fault', 'startet-nicht')
    .field('fehler', 'Das Gerät startet nicht mehr.')
    .field('c_vorname', 'Erika')
    .field('c_nachname', 'Mustermann')
    .field('c_strasse', 'Musterstraße')
    .field('c_nr', '12a')
    .field('c_plz', postalCode)
    .field('c_ort', 'Mainz')
    .field('c_tel', '+49 6131 123456')
    .field('c_mail', 'erika@example.de')
    .field('shipping', 'dhl');
}

describe('POST /online-repair-requests', () => {
  it('verlangt den konfigurierten Bearer-Schlüssel', async () => {
    const {app, workflow} = testApp();

    const response = await request(app).post('/online-repair-requests');

    assert.equal(response.status, 401);
    assert.equal(response.body.error, 'unauthorized');
    assert.equal(workflow.input, undefined);
  });

  it('verlangt einen gültigen Idempotency-Key', async () => {
    const {app, workflow} = testApp();

    const response = await request(app)
      .post('/online-repair-requests')
      .set('Authorization', `Bearer ${API_KEY}`);

    assert.equal(response.status, 422);
    assert.equal(response.body.fields[0]?.field, 'Idempotency-Key');
    assert.equal(workflow.input, undefined);
  });

  it('liefert feldbezogene Validierungsfehler', async () => {
    const {app, workflow} = testApp();

    const response = await validRequest(app, '1234');

    assert.equal(response.status, 422);
    assert.ok(
      response.body.fields.some(
        (error: {field: string; code: string}) =>
          error.field === 'c_plz' && error.code === 'invalid_postal_code',
      ),
    );
    assert.equal(workflow.input, undefined);
  });

  it('liefert bei Erfolg die Daten für den direkten Label-Download', async () => {
    const {app, workflow} = testApp();

    const response = await validRequest(app);

    assert.equal(response.status, 201);
    assert.equal(workflow.input?.idempotencyKey, IDEMPOTENCY_KEY);
    assert.deepEqual(response.body, {
      onlineOrderNumber: 'ON-26080001',
      labelStatus: 'created',
      message: 'Das Label wurde erstellt.',
      shipmentNumber: '123456789012',
      label: {
        reference: '64b64c000000000000000001',
        contentType: 'application/pdf',
        filename: 'ON-26080001.pdf',
        downloadUrl: '/online-repair-requests/ON-26080001/label',
      },
    });
  });

  it('weist mehr als fünf Multipart-Fotos zurück', async () => {
    const {app, workflow} = testApp();
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    let pending = validRequest(app);
    for (let index = 0; index < 6; index += 1) {
      pending = pending.attach('photos', jpeg, {
        filename: `schaden-${index}.jpg`,
        contentType: 'image/jpeg',
      });
    }

    const response = await pending;

    assert.equal(response.status, 422);
    assert.equal(response.body.fields[0]?.field, 'photos');
    assert.equal(workflow.input, undefined);
  });
});
