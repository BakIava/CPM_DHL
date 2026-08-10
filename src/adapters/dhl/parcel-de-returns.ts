import {Readable} from 'node:stream';
import type {ObjectId} from 'mongodb';
import type {DhlConfig, DhlEnvironment} from '../../config/env.js';
import type {OnlineRepairFileUpload} from '../../repositories/online-repair-file-repositories.js';

const DHL_ENDPOINTS: Record<
  DhlEnvironment,
  {authTokenUrl: string; returnsOrderUrl: string}
> = {
  cit: {
    authTokenUrl:
      'https://api-sandbox.dhl.com/parcel/de/account/auth/ropc/v1/token',
    returnsOrderUrl:
      'https://api-sandbox.dhl.com/parcel/de/shipping/returns/v1/orders?labelType=SHIPMENT_LABEL',
  },
  production: {
    authTokenUrl: 'https://api-eu.dhl.com/parcel/de/account/auth/ropc/v1/token',
    returnsOrderUrl:
      'https://api-eu.dhl.com/parcel/de/shipping/returns/v1/orders?labelType=SHIPMENT_LABEL',
  },
};
const REQUEST_TIMEOUT_MS = 15_000;
const ONLINE_ORDER_NUMBER_PATTERN = /^ON-\d{8}$/;
const GERMAN_POSTAL_CODE_PATTERN = /^\d{5}$/;

export interface ParcelDeReturnShipper {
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
}

export interface CreateParcelDeReturnInput {
  onlineOrderNumber: string;
  shipper: ParcelDeReturnShipper;
}

export interface CreateParcelDeReturnResult {
  shipmentNumber: string;
  labelReference: ObjectId;
}

export interface ParcelDeReturnsLabelStorage {
  upload(input: OnlineRepairFileUpload): Promise<ObjectId>;
}

interface DhlTokenResponse {
  access_token?: unknown;
}

interface DhlReturnsResponse {
  shipmentNo?: unknown;
  label?: {
    b64?: unknown;
  };
}

export class DhlParcelDeReturnsError extends Error {
  public constructor(
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'DhlParcelDeReturnsError';
  }
}

export class DhlParcelDeReturnsAdapter {
  public constructor(
    private readonly config: DhlConfig,
    private readonly labels: ParcelDeReturnsLabelStorage,
    private readonly fetchFn: typeof fetch = globalThis.fetch,
  ) {}

  public async createReturn(
    input: CreateParcelDeReturnInput,
  ): Promise<CreateParcelDeReturnResult> {
    validateInput(input);

    const accessToken = await this.requestAccessToken();
    const dhlResponse = await this.requestReturnLabel(input, accessToken);
    const shipmentNumber = readRequiredString(
      dhlResponse.shipmentNo,
      'DHL-Antwort enthält keine Sendungsnummer.',
    );
    const encodedLabel = readRequiredString(
      dhlResponse.label?.b64,
      'DHL-Antwort enthält kein PDF-Label.',
    );
    const pdf = decodePdf(encodedLabel);

    const labelReference = await this.labels.upload({
      onlineOrderNumber: input.onlineOrderNumber,
      filename: `${input.onlineOrderNumber}.pdf`,
      contentType: 'application/pdf',
      source: Readable.from([pdf]),
    });

    return {shipmentNumber, labelReference};
  }

  private async requestAccessToken(): Promise<string> {
    const body = new URLSearchParams({
      grant_type: 'password',
      client_id: this.config.apiKey,
      client_secret: this.config.apiSecret,
      username: this.config.username,
      password: this.config.password,
    });

    const response = await this.fetchFn(
      DHL_ENDPOINTS[this.config.environment].authTokenUrl,
      {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );

    if (!response.ok) {
      throw new DhlParcelDeReturnsError(
        'DHL-Authentifizierung ist fehlgeschlagen.',
        response.status,
      );
    }

    const payload = (await readJson(response, 'Ungültige Antwort der DHL Authentication API.')) as DhlTokenResponse;
    return readRequiredString(payload.access_token, 'DHL Authentication API lieferte keinen Access-Token.');
  }

  private async requestReturnLabel(
    input: CreateParcelDeReturnInput,
    accessToken: string,
  ): Promise<DhlReturnsResponse> {
    const shipper = input.shipper;
    const requestBody: Record<string, unknown> = {
      receiverId: this.config.receiverId,
      customerReference: input.onlineOrderNumber,
      shipmentReference: input.onlineOrderNumber,
      shipper: {
        name1: `${shipper.firstName.trim()} ${shipper.lastName.trim()}`,
        ...(shipper.company?.trim() ? {name2: shipper.company.trim()} : {}),
        addressStreet: shipper.street.trim(),
        addressHouse: shipper.houseNumber.trim(),
        postalCode: shipper.postalCode,
        city: shipper.city.trim(),
        ...(shipper.email?.trim() ? {email: shipper.email.trim()} : {}),
        ...(shipper.phone?.trim() ? {phone: shipper.phone.trim()} : {}),
      },
    };

    const response = await this.fetchFn(
      DHL_ENDPOINTS[this.config.environment].returnsOrderUrl,
      {
        method: 'POST',
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );

    if (!response.ok) {
      throw new DhlParcelDeReturnsError(
        'DHL-Retourenlabel konnte nicht erstellt werden.',
        response.status,
      );
    }

    return (await readJson(response, 'Ungültige Antwort der DHL Returns API.')) as DhlReturnsResponse;
  }
}

function validateInput(input: CreateParcelDeReturnInput): void {
  if (!ONLINE_ORDER_NUMBER_PATTERN.test(input.onlineOrderNumber)) {
    throw new DhlParcelDeReturnsError(
      'Die DHL-Referenz muss dem Format ON-YYMMNNNN entsprechen.',
    );
  }

  if (input.shipper.countryCode !== 'DE') {
    throw new DhlParcelDeReturnsError('Parcel DE Returns ist nur für deutsche Einsendungen konfiguriert.');
  }

  if (!GERMAN_POSTAL_CODE_PATTERN.test(input.shipper.postalCode)) {
    throw new DhlParcelDeReturnsError('Die Absenderadresse benötigt eine deutsche Postleitzahl.');
  }

  const requiredAddressFields = [
    input.shipper.firstName,
    input.shipper.lastName,
    input.shipper.street,
    input.shipper.houseNumber,
    input.shipper.city,
  ];
  if (requiredAddressFields.some((value) => !value.trim())) {
    throw new DhlParcelDeReturnsError('Die deutsche Absenderadresse ist unvollständig.');
  }
}

async function readJson(response: Response, message: string): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new DhlParcelDeReturnsError(message, response.status);
  }
}

function readRequiredString(value: unknown, message: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new DhlParcelDeReturnsError(message);
  }
  return value;
}

function decodePdf(encodedLabel: string): Buffer {
  const normalized = encodedLabel.replace(/\s/g, '');
  if (!normalized || normalized.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) {
    throw new DhlParcelDeReturnsError('DHL-Antwort enthält ein ungültig kodiertes PDF-Label.');
  }

  const pdf = Buffer.from(normalized, 'base64');
  if (pdf.length < 5 || pdf.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new DhlParcelDeReturnsError('DHL-Antwort enthält kein gültiges PDF-Label.');
  }
  return pdf;
}
