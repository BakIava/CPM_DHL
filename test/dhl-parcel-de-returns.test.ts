import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {ObjectId} from 'mongodb';
import {
  DhlParcelDeReturnsAdapter,
  DhlParcelDeReturnsError,
  type CreateParcelDeReturnInput,
} from '../src/adapters/dhl/parcel-de-returns.js';
import type {DhlCitConfig} from '../src/config/env.js';
import type {OnlineRepairFileUpload} from '../src/repositories/online-repair-file-repositories.js';

const config: DhlCitConfig = {
  apiKey: 'test-api-key',
  apiSecret: 'test-api-secret',
  username: 'test-user',
  password: 'test-password',
};

function validInput(): CreateParcelDeReturnInput {
  return {
    onlineOrderNumber: 'ON-26080001',
    shipper: {
      firstName: 'Erika',
      lastName: 'Mustermann',
      company: 'Beispiel GmbH',
      street: 'Musterstraße',
      houseNumber: '12a',
      postalCode: '55116',
      city: 'Mainz',
      email: 'erika@example.de',
      phone: '+49 6131 123456',
      countryCode: 'DE',
    },
  };
}

class LabelStorageStub {
  public uploadInput: OnlineRepairFileUpload | undefined;
  public pdf: Buffer | undefined;
  public readonly fileId = new ObjectId();

  public async upload(input: OnlineRepairFileUpload): Promise<ObjectId> {
    this.uploadInput = input;
    const chunks: Buffer[] = [];
    for await (const chunk of input.source) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    this.pdf = Buffer.concat(chunks);
    return this.fileId;
  }
}

describe('DHL Parcel DE Returns CIT Adapter', () => {
  it('authentifiziert, erstellt ein deutsches PDF-Label und speichert es in GridFS', async () => {
    const requests: Array<{url: string; init: RequestInit | undefined}> = [];
    const pdf = Buffer.from('%PDF-1.7\ntest label', 'ascii');
    const fetchStub = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      requests.push({url: input.toString(), init});
      if (input.toString().endsWith('/token')) {
        return Response.json({access_token: 'test-access-token'});
      }
      return Response.json({shipmentNo: '123456789012', label: {b64: pdf.toString('base64')}});
    };
    const labels = new LabelStorageStub();
    const adapter = new DhlParcelDeReturnsAdapter(config, labels, fetchStub as typeof fetch);

    const result = await adapter.createReturn(validInput());

    assert.equal(result.shipmentNumber, '123456789012');
    assert.equal(result.labelReference.equals(labels.fileId), true);
    assert.equal(requests[0]?.url, 'https://api-sandbox.dhl.com/parcel/de/account/auth/ropc/v1/token');
    assert.equal(
      requests[1]?.url,
      'https://api-sandbox.dhl.com/parcel/de/shipping/returns/v1/orders?labelType=SHIPMENT_LABEL',
    );
    const orderBody = JSON.parse(String(requests[1]?.init?.body)) as Record<string, unknown>;
    assert.equal(orderBody.receiverId, 'deu');
    assert.equal(orderBody.customerReference, 'ON-26080001');
    assert.equal(orderBody.shipmentReference, 'ON-26080001');
    assert.deepEqual(orderBody.shipper, {
      name1: 'Erika Mustermann',
      name2: 'Beispiel GmbH',
      addressStreet: 'Musterstraße',
      addressHouse: '12a',
      postalCode: '55116',
      city: 'Mainz',
      email: 'erika@example.de',
      phone: '+49 6131 123456',
    });
    assert.equal(labels.uploadInput?.onlineOrderNumber, 'ON-26080001');
    assert.equal(labels.uploadInput?.contentType, 'application/pdf');
    assert.deepEqual(labels.pdf, pdf);
  });

  it('weist nichtdeutsche Einsendungen vor einem API-Aufruf zurück', async () => {
    let called = false;
    const fetchStub = async (): Promise<Response> => {
      called = true;
      return Response.json({});
    };
    const adapter = new DhlParcelDeReturnsAdapter(
      config,
      new LabelStorageStub(),
      fetchStub as typeof fetch,
    );
    const input = validInput();
    const invalidInput = {
      ...input,
      shipper: {...input.shipper, countryCode: 'FR'},
    } as unknown as CreateParcelDeReturnInput;

    await assert.rejects(adapter.createReturn(invalidInput), DhlParcelDeReturnsError);
    assert.equal(called, false);
  });

  it('speichert keine ungültige PDF-Antwort', async () => {
    const fetchStub = async (input: string | URL | Request): Promise<Response> => {
      if (input.toString().endsWith('/token')) {
        return Response.json({access_token: 'test-access-token'});
      }
      return Response.json({
        shipmentNo: '123456789012',
        label: {b64: Buffer.from('kein pdf').toString('base64')},
      });
    };
    const labels = new LabelStorageStub();
    const adapter = new DhlParcelDeReturnsAdapter(config, labels, fetchStub as typeof fetch);

    await assert.rejects(adapter.createReturn(validInput()), DhlParcelDeReturnsError);
    assert.equal(labels.uploadInput, undefined);
  });
});
