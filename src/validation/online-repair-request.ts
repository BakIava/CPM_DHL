import type {
  OnlineRepairBillingAddress,
  OnlineRepairContact,
  OnlineRepairDeliveryAddress,
  OnlineRepairDevice,
  OnlineRepairDeviceType,
  OnlineRepairShippingMethod,
} from '../models/online-repair-request.js';

export const MAX_PHOTO_COUNT = 5;
export const MAX_PHOTO_SIZE = 10 * 1024 * 1024;

const DEVICE_TYPES = new Set<OnlineRepairDeviceType>(['notebook', 'pc', 'datentraeger']);
const SHIPPING_METHODS = new Set<OnlineRepairShippingMethod>(['dhl', 'kurier', 'filiale']);
const PHOTO_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const APPROVAL_PRESETS = new Set(['50', '100', '150']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GERMAN_POSTAL_CODE_PATTERN = /^\d{5}$/;
const PHONE_PATTERN = /^[0-9+()/.\s-]{5,50}$/;

export interface UploadedPhoto {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface FieldValidationError {
  field: string;
  code: string;
  message: string;
}

export interface ValidatedOnlineRepairRequest {
  device: OnlineRepairDevice;
  fault: {
    type: string;
    description: string;
  };
  contact: OnlineRepairContact;
  deliveryAddress?: OnlineRepairDeliveryAddress;
  billingAddress?: OnlineRepairBillingAddress;
  shippingMethod: OnlineRepairShippingMethod;
}

export type OnlineRepairValidationResult =
  | {success: true; data: ValidatedOnlineRepairRequest}
  | {success: false; errors: FieldValidationError[]};

function text(body: Record<string, unknown>, field: string): string {
  const value = body[field];
  return typeof value === 'string' ? value.trim() : '';
}

function optionalText(
  body: Record<string, unknown>,
  field: string,
  errors: FieldValidationError[],
  maxLength: number,
): string | undefined {
  const value = text(body, field);
  if (value.length > maxLength) {
    errors.push({
      field,
      code: 'too_long',
      message: `${field} darf höchstens ${maxLength} Zeichen enthalten.`,
    });
  }
  return value || undefined;
}

function addRequiredText(
  body: Record<string, unknown>,
  field: string,
  label: string,
  errors: FieldValidationError[],
  maxLength: number = 200,
): string {
  const value = text(body, field);

  if (!value) {
    errors.push({field, code: 'required', message: `${label} ist erforderlich.`});
  } else if (value.length > maxLength) {
    errors.push({
      field,
      code: 'too_long',
      message: `${label} darf höchstens ${maxLength} Zeichen enthalten.`,
    });
  }

  return value;
}

function readBoolean(
  body: Record<string, unknown>,
  field: string,
  errors: FieldValidationError[],
): boolean {
  const value = text(body, field);
  if (!value || value === '0' || value === 'false') return false;
  if (value === '1' || value === 'true') return true;

  errors.push({
    field,
    code: 'invalid_boolean',
    message: `${field} muss 1, 0, true oder false sein.`,
  });
  return false;
}

function addPostalCodeError(
  postalCode: string,
  field: string,
  errors: FieldValidationError[],
): void {
  if (postalCode && !GERMAN_POSTAL_CODE_PATTERN.test(postalCode)) {
    errors.push({
      field,
      code: 'invalid_postal_code',
      message: 'Eine gültige deutsche Postleitzahl mit fünf Ziffern ist erforderlich.',
    });
  }
}

function hasAny(body: Record<string, unknown>, fields: string[]): boolean {
  return fields.some((field) => Boolean(text(body, field)));
}

function matchesPhotoSignature(photo: UploadedPhoto): boolean {
  const bytes = photo.buffer;

  if (photo.mimetype === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }

  if (photo.mimetype === 'image/png') {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return signature.every((byte, index) => bytes[index] === byte);
  }

  if (photo.mimetype === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
      bytes.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }

  return false;
}

function validatePhotos(photos: UploadedPhoto[], errors: FieldValidationError[]): void {
  if (photos.length > MAX_PHOTO_COUNT) {
    errors.push({
      field: 'photos',
      code: 'too_many_files',
      message: `Es dürfen höchstens ${MAX_PHOTO_COUNT} Fehlerfotos hochgeladen werden.`,
    });
    return;
  }

  photos.forEach((photo, index) => {
    const field = `photos[${index}]`;
    if (!photo.originalname.trim() || photo.originalname.length > 255) {
      errors.push({
        field,
        code: 'invalid_filename',
        message: 'Der Dateiname muss zwischen 1 und 255 Zeichen lang sein.',
      });
    }
    if (photo.size > MAX_PHOTO_SIZE) {
      errors.push({
        field,
        code: 'file_too_large',
        message: 'Das Bild darf höchstens 10 MB groß sein.',
      });
    }

    if (!PHOTO_MIME_TYPES.has(photo.mimetype) || !matchesPhotoSignature(photo)) {
      errors.push({
        field,
        code: 'invalid_file_type',
        message: 'Nur gültige JPEG-, PNG- oder WebP-Bilder sind erlaubt.',
      });
    }
  });
}

export function validateOnlineRepairRequest(
  body: Record<string, unknown>,
  photos: UploadedPhoto[],
): OnlineRepairValidationResult {
  const errors: FieldValidationError[] = [];

  const deviceValue = addRequiredText(body, 'device', 'Geräteart', errors, 30);
  const manufacturer = addRequiredText(body, 'hersteller', 'Hersteller', errors);
  const faultType = addRequiredText(body, 'fault', 'Fehlerart', errors, 100);
  const description = addRequiredText(body, 'fehler', 'Fehlerbeschreibung', errors, 5_000);
  const firstName = addRequiredText(body, 'c_vorname', 'Vorname', errors, 100);
  const lastName = addRequiredText(body, 'c_nachname', 'Nachname', errors, 100);
  const street = addRequiredText(body, 'c_strasse', 'Straße', errors, 200);
  const houseNumber = addRequiredText(body, 'c_nr', 'Hausnummer', errors, 30);
  const postalCode = addRequiredText(body, 'c_plz', 'Postleitzahl', errors, 5);
  const city = addRequiredText(body, 'c_ort', 'Ort', errors, 100);
  const phone = addRequiredText(body, 'c_tel', 'Telefonnummer', errors, 50);
  const email = addRequiredText(body, 'c_mail', 'E-Mail-Adresse', errors, 320);
  const shippingValue = addRequiredText(body, 'shipping', 'Versandart', errors, 30);

  if (deviceValue && !DEVICE_TYPES.has(deviceValue as OnlineRepairDeviceType)) {
    errors.push({field: 'device', code: 'invalid_choice', message: 'Unbekannte Geräteart.'});
  }
  if (shippingValue && !SHIPPING_METHODS.has(shippingValue as OnlineRepairShippingMethod)) {
    errors.push({field: 'shipping', code: 'invalid_choice', message: 'Unbekannte Versandart.'});
  }
  if (email && !EMAIL_PATTERN.test(email)) {
    errors.push({field: 'c_mail', code: 'invalid_email', message: 'Ungültige E-Mail-Adresse.'});
  }
  if (phone && !PHONE_PATTERN.test(phone)) {
    errors.push({field: 'c_tel', code: 'invalid_phone', message: 'Ungültige Telefonnummer.'});
  }
  addPostalCodeError(postalCode, 'c_plz', errors);

  const deliveryFields = ['l_vorname', 'l_nachname', 'l_strasse', 'l_nr', 'l_plz', 'l_ort'];
  let deliveryAddress: OnlineRepairDeliveryAddress | undefined;
  if (hasAny(body, deliveryFields)) {
    const deliveryPostalCode = addRequiredText(body, 'l_plz', 'Liefer-Postleitzahl', errors, 5);
    deliveryAddress = {
      firstName: addRequiredText(body, 'l_vorname', 'Liefer-Vorname', errors, 100),
      lastName: addRequiredText(body, 'l_nachname', 'Liefer-Nachname', errors, 100),
      street: addRequiredText(body, 'l_strasse', 'Liefer-Straße', errors, 200),
      houseNumber: addRequiredText(body, 'l_nr', 'Liefer-Hausnummer', errors, 30),
      postalCode: deliveryPostalCode,
      city: addRequiredText(body, 'l_ort', 'Liefer-Ort', errors, 100),
      countryCode: 'DE',
    };
    addPostalCodeError(deliveryPostalCode, 'l_plz', errors);
  }

  const billingFields = ['r_firma', 'r_strasse', 'r_nr', 'r_plz', 'r_ort'];
  let billingAddress: OnlineRepairBillingAddress | undefined;
  if (hasAny(body, billingFields)) {
    const billingPostalCode = addRequiredText(body, 'r_plz', 'Rechnungs-Postleitzahl', errors, 5);
    billingAddress = {
      companyOrName: addRequiredText(body, 'r_firma', 'Firma oder Name', errors, 200),
      street: addRequiredText(body, 'r_strasse', 'Rechnungs-Straße', errors, 200),
      houseNumber: addRequiredText(body, 'r_nr', 'Rechnungs-Hausnummer', errors, 30),
      postalCode: billingPostalCode,
      city: addRequiredText(body, 'r_ort', 'Rechnungs-Ort', errors, 100),
      countryCode: 'DE',
    };
    addPostalCodeError(billingPostalCode, 'r_plz', errors);
  }

  if (shippingValue === 'kurier' && postalCode && !/^551\d{2}$/.test(postalCode)) {
    errors.push({
      field: 'shipping',
      code: 'outside_courier_area',
      message: 'Kurier-Abholung ist nur für Mainzer Postleitzahlen im Bereich 551xx verfügbar.',
    });
  }

  const approvalValue = text(body, 'freigabe');
  let repairApproval: OnlineRepairDevice['repairApproval'];
  if (approvalValue === 'keine') {
    repairApproval = {kind: 'none'};
  } else if (approvalValue === 'custom' || APPROVAL_PRESETS.has(approvalValue)) {
    const amountValue = approvalValue === 'custom' ? text(body, 'freigabe_betrag') : approvalValue;
    const amountEuro = Number(amountValue);
    if (!Number.isSafeInteger(amountEuro) || amountEuro <= 0) {
      errors.push({
        field: approvalValue === 'custom' ? 'freigabe_betrag' : 'freigabe',
        code: 'invalid_amount',
        message: 'Die Reparaturfreigabe muss ein positiver Euro-Ganzbetrag sein.',
      });
    } else {
      repairApproval = {kind: 'limit', amountEuro};
    }
  } else if (approvalValue) {
    errors.push({
      field: 'freigabe',
      code: 'invalid_choice',
      message: 'Unbekannte Reparaturfreigabe.',
    });
  }

  const powerSupply = readBoolean(body, 'zub_netzteil', errors);
  const bag = readBoolean(body, 'zub_tasche', errors);
  validatePhotos(photos, errors);

  if (errors.length > 0) return {success: false, errors};

  const device: OnlineRepairDevice = {
    type: deviceValue as OnlineRepairDeviceType,
    manufacturer,
    accessories: {
      powerSupply,
      bag,
    },
  };
  const model = optionalText(body, 'modell', errors, 200);
  const serialNumber = optionalText(body, 'seriennummer', errors, 200);
  if (model) device.model = model;
  if (serialNumber) device.serialNumber = serialNumber;
  if (repairApproval) device.repairApproval = repairApproval;

  if (errors.length > 0) return {success: false, errors};
  const contact: OnlineRepairContact = {
    firstName,
    lastName,
    address: {street, houseNumber, postalCode, city, countryCode: 'DE'},
    phone,
    email,
  };
  const company = optionalText(body, 'c_firma', errors, 200);
  if (company) contact.company = company;

  if (errors.length > 0) return {success: false, errors};

  const data: ValidatedOnlineRepairRequest = {
    device,
    fault: {type: faultType, description},
    contact,
    shippingMethod: shippingValue as OnlineRepairShippingMethod,
  };
  if (deliveryAddress) data.deliveryAddress = deliveryAddress;
  if (billingAddress) data.billingAddress = billingAddress;

  return {success: true, data};
}
