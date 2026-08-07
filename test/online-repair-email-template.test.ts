import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  EMAIL_BRANDING,
  dhlTrackingUrl,
  renderCustomerLabelEmail,
  type CustomerLabelEmailInput,
} from '../src/modules/online-repair/email-templates/index.js';

function input(overrides: Partial<CustomerLabelEmailInput> = {}): CustomerLabelEmailInput {
  return {
    onlineOrderNumber: 'ON-26080001',
    firstName: 'Ömer Halit',
    lastName: 'Saygili',
    device: {type: 'notebook', manufacturer: 'Lenovo'},
    label: {status: 'created', shipmentNumber: '999993953502'},
    ...overrides,
  };
}

describe('Kundenmail-Template „Variante 2 · Beleg"', () => {
  it('rendert die Label-Variante mit Beleg-Tabelle, Sendungsnummer und Tracking-Link', () => {
    const email = renderCustomerLabelEmail(input());

    assert.equal(
      email.subject,
      'Ihr DHL-Retourenlabel zum Reparaturauftrag ON-26080001',
    );
    assert.match(email.html, /^<!doctype html>/);
    assert.match(email.html, /<title>Reparaturauftrag ON-26080001 — Computer Planet Mainz<\/title>/);
    assert.match(email.html, /Guten Tag Ömer Halit Saygili,/);
    assert.match(email.html, /Vielen Dank — wir haben alles\./);
    assert.match(email.html, /Auftragsübersicht/);
    assert.match(email.html, /999&nbsp;993&nbsp;953&nbsp;502/);
    assert.match(email.html, /Notebook · Lenovo/);
    assert.match(email.html, /Eingegangen — Label erstellt/);
    assert.match(email.html, /DHL-Retourenlabel · PDF im Anhang/);
    assert.ok(email.html.includes(dhlTrackingUrl('999993953502')));

    // Nummerierte Schritte 01–04 aus der Vorlage.
    for (const step of ['01', '02', '03', '04']) {
      assert.ok(email.html.includes(`>${step}</td>`), `Schritt ${step} fehlt`);
    }

    // Footer mit Firmendaten und Rechtstexten.
    assert.ok(email.html.includes(EMAIL_BRANDING.legalName));
    assert.ok(email.html.includes(EMAIL_BRANDING.imprintUrl));
    assert.ok(email.html.includes(EMAIL_BRANDING.privacyUrl));

    // Text-Fallback für Clients ohne HTML.
    assert.match(email.text, /Guten Tag Ömer Halit Saygili,/);
    assert.match(email.text, /Sendungsnummer: 999993953502/);
    assert.match(email.text, /Gerät: Notebook · Lenovo/);
    assert.doesNotMatch(email.text, /</);
  });

  it('rendert die Nachreich-Variante ohne Sendungsnummer und Tracking-Link', () => {
    const email = renderCustomerLabelEmail(input({label: {status: 'manual_required'}}));

    assert.equal(email.subject, 'Ihr Retourenlabel zum Reparaturauftrag ON-26080001');
    assert.match(email.html, /DHL-Retourenlabel · wird nachgereicht/);
    assert.match(email.html, /Eingegangen — Label folgt/);
    assert.doesNotMatch(email.html, /Sendungsnummer/);
    assert.doesNotMatch(email.html, /dhl\.de/);
    assert.match(email.html, /Retourenlabel abwarten/);
    assert.match(email.text, /kurzfristig per E-Mail nachgereicht/);
    assert.doesNotMatch(email.text, /Sendungsnummer/);
  });

  it('nimmt das Modell in die Gerätezeile auf', () => {
    const email = renderCustomerLabelEmail(
      input({device: {type: 'datentraeger', manufacturer: 'Samsung', model: 'T7 Shield'}}),
    );

    assert.match(email.html, /Datenträger · Samsung · T7 Shield/);
    assert.match(email.text, /Gerät: Datenträger · Samsung · T7 Shield/);
  });

  it('maskiert HTML-Sonderzeichen aus Kunden- und Auftragsdaten', () => {
    const email = renderCustomerLabelEmail(
      input({
        firstName: '<script>alert(1)</script>',
        lastName: 'Müller & Söhne',
        device: {type: 'pc', manufacturer: 'Acme "Pro"'},
      }),
    );

    assert.doesNotMatch(email.html, /<script>/);
    assert.match(email.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(email.html, /Müller &amp; Söhne/);
    assert.match(email.html, /Acme &quot;Pro&quot;/);
  });
});
