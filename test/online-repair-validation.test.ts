import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  MAX_PHOTO_SIZE,
  validateOnlineRepairRequest,
  type UploadedPhoto,
} from '../src/validation/online-repair-request.js';

function validBody(): Record<string, unknown> {
  return {
    device: 'notebook',
    hersteller: 'Lenovo',
    modell: 'ThinkPad T14',
    seriennummer: 'ABC123',
    zub_netzteil: '1',
    zub_tasche: '0',
    freigabe: '100',
    fault: 'startet-nicht',
    fehler: 'Das Gerät startet nicht mehr.',
    c_vorname: 'Erika',
    c_nachname: 'Mustermann',
    c_strasse: 'Musterstraße',
    c_nr: '12a',
    c_plz: '55116',
    c_ort: 'Mainz',
    c_tel: '+49 6131 123456',
    c_mail: 'erika@example.de',
    shipping: 'dhl',
  };
}

function photo(mimetype: string, buffer: Buffer, size: number = buffer.length): UploadedPhoto {
  return {originalname: 'schaden.bin', mimetype, size, buffer};
}

describe('Online-Reparaturauftragsvalidierung', () => {
  it('übernimmt einen gültigen Gastauftrag und setzt Deutschland fest', () => {
    const body = {...validBody(), geraet_pass: 'darf-nicht-gespeichert-werden'};
    const result = validateOnlineRepairRequest(body, []);

    assert.equal(result.success, true);
    if (!result.success) return;
    assert.equal(result.data.contact.address.countryCode, 'DE');
    assert.equal(result.data.device.accessCredential, undefined);
    assert.deepEqual(result.data.device.repairApproval, {kind: 'limit', amountEuro: 100});
  });

  it('liefert feldbezogene Fehler für fehlende und ungültige Kontaktdaten', () => {
    const result = validateOnlineRepairRequest(
      {...validBody(), c_vorname: '', c_plz: '1234', c_mail: 'ungueltig'},
      [],
    );

    assert.equal(result.success, false);
    if (result.success) return;
    assert.ok(result.errors.some((error) => error.field === 'c_vorname' && error.code === 'required'));
    assert.ok(result.errors.some((error) => error.field === 'c_plz' && error.code === 'invalid_postal_code'));
    assert.ok(result.errors.some((error) => error.field === 'c_mail' && error.code === 'invalid_email'));
  });

  it('weist mehr als fünf Fotos zurück', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    const result = validateOnlineRepairRequest(
      validBody(),
      Array.from({length: 6}, () => photo('image/jpeg', jpeg)),
    );

    assert.equal(result.success, false);
    if (result.success) return;
    assert.ok(result.errors.some((error) => error.field === 'photos' && error.code === 'too_many_files'));
  });

  it('prüft Größe, MIME-Typ und tatsächliche Bildsignatur', () => {
    const result = validateOnlineRepairRequest(validBody(), [
      photo('image/jpeg', Buffer.from('kein jpeg')),
      photo('image/gif', Buffer.from('GIF89a')),
      photo('image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), MAX_PHOTO_SIZE + 1),
    ]);

    assert.equal(result.success, false);
    if (result.success) return;
    assert.ok(result.errors.some((error) => error.field === 'photos[0]' && error.code === 'invalid_file_type'));
    assert.ok(result.errors.some((error) => error.field === 'photos[1]' && error.code === 'invalid_file_type'));
    assert.ok(result.errors.some((error) => error.field === 'photos[2]' && error.code === 'file_too_large'));
  });

  it('akzeptiert JPEG, PNG und WebP anhand ihrer Signaturen', () => {
    const photos = [
      photo('image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0x00])),
      photo('image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      photo('image/webp', Buffer.from('RIFF0000WEBP', 'ascii')),
    ];

    assert.equal(validateOnlineRepairRequest(validBody(), photos).success, true);
  });
});
