import type {OnlineRepairDeviceType} from '../../../models/online-repair-request.js';
import {EMAIL_BRANDING, dhlTrackingUrl} from './branding.js';
import {escapeHtml, nonBreaking} from './html.js';
import {COLOR, FONT} from './theme.js';

export interface CustomerLabelEmailDevice {
  type: OnlineRepairDeviceType;
  manufacturer: string;
  model?: string;
}

export type CustomerLabelEmailLabel =
  | {status: 'created'; shipmentNumber: string}
  | {status: 'manual_required'};

export interface CustomerLabelEmailInput {
  onlineOrderNumber: string;
  firstName: string;
  lastName: string;
  device: CustomerLabelEmailDevice;
  label: CustomerLabelEmailLabel;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

interface Step {
  title: string;
  detail?: string;
}

const DEVICE_LABELS: Record<OnlineRepairDeviceType, string> = {
  notebook: 'Notebook',
  pc: 'PC',
  datentraeger: 'Datenträger',
};

const CREATED_STEPS: Step[] = [
  {title: 'Label ausdrucken & Gerät verpacken'},
  {title: 'Bei DHL abgeben', detail: 'Versand zu uns kostenfrei'},
  {title: 'Kostenlose Diagnose', detail: 'nach Eingang'},
  {title: 'Festpreis-Angebot', detail: 'Reparatur erst nach Ihrer Freigabe'},
];

const MANUAL_STEPS: Step[] = [
  {title: 'Retourenlabel abwarten', detail: 'wir senden es Ihnen per E-Mail'},
  {title: 'Label ausdrucken & Gerät verpacken'},
  {title: 'Bei DHL abgeben', detail: 'Versand zu uns kostenfrei'},
  {title: 'Festpreis-Angebot nach kostenloser Diagnose', detail: 'Reparatur erst nach Ihrer Freigabe'},
];

/**
 * Rendert die Kundenbestätigung zum DHL-Retourenlabel
 * nach der Design-Vorlage „Variante 2 · Beleg / strukturiert hell".
 */
export function renderCustomerLabelEmail(input: CustomerLabelEmailInput): RenderedEmail {
  const customerName = `${input.firstName} ${input.lastName}`.trim();
  const device = deviceLabel(input.device);
  const shipmentNumber =
    input.label.status === 'created' ? input.label.shipmentNumber : undefined;
  const created = shipmentNumber !== undefined;

  return {
    subject: created
      ? `Ihr DHL-Retourenlabel zum Reparaturauftrag ${input.onlineOrderNumber}`
      : `Ihr Retourenlabel zum Reparaturauftrag ${input.onlineOrderNumber}`,
    html: renderHtml({
      onlineOrderNumber: input.onlineOrderNumber,
      customerName,
      device,
      shipmentNumber,
    }),
    text: renderText({
      onlineOrderNumber: input.onlineOrderNumber,
      customerName,
      device,
      shipmentNumber,
    }),
  };
}

interface TemplateData {
  onlineOrderNumber: string;
  customerName: string;
  device: string;
  /** Gesetzt, sobald DHL ein Label erzeugt hat — sonst gilt die Nachreich-Variante. */
  shipmentNumber: string | undefined;
}

function renderHtml(data: TemplateData): string {
  const shipmentNumber = data.shipmentNumber;
  const created = shipmentNumber !== undefined;
  const preheader = created
    ? `Auftrag ${data.onlineOrderNumber} bestätigt · DHL-Retourenlabel als PDF im Anhang · Sendungsnummer ${shipmentNumber}.`
    : `Auftrag ${data.onlineOrderNumber} bestätigt · Ihr DHL-Retourenlabel reichen wir kurzfristig per E-Mail nach.`;
  const intro = created
    ? 'Ihr Reparaturauftrag ist bei uns eingegangen. Das DHL-Retourenlabel liegt als PDF im Anhang — ausdrucken, auf das gut verpackte Gerät kleben und bei DHL abgeben. Der Versand zu uns ist für Sie kostenfrei.'
    : 'Ihr Reparaturauftrag ist bei uns eingegangen. Ihr DHL-Retourenlabel erstellen wir von Hand und senden es Ihnen kurzfristig in einer separaten E-Mail. Der Versand zu uns ist für Sie kostenfrei.';

  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="color-scheme" content="light dark" />
<meta name="supported-color-schemes" content="light dark" />
<title>${escapeHtml(`Reparaturauftrag ${data.onlineOrderNumber} — ${EMAIL_BRANDING.signature}`)}</title>
<style>
  body{margin:0;padding:0;background:${COLOR.page};}
  a{text-decoration:none;}
  a:hover{opacity:.85;}
  @media (max-width:620px){
    .wrap{width:100%!important;}
    .px{padding-left:26px!important;padding-right:26px!important;}
  }
</style>
</head>
<body style="margin:0;padding:0;background:${COLOR.page};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;color:${COLOR.page};font-size:1px;line-height:1px;">${escapeHtml(preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLOR.page};">
<tr><td align="center" style="padding:30px 12px;">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:${COLOR.surface};border:1px solid ${COLOR.border};border-radius:8px;">

  <!-- HEADER -->
  <tr><td class="px" style="padding:26px 46px;border-bottom:1px solid ${COLOR.hairline};">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="width:36px;height:36px;background:${COLOR.ink};border-radius:6px;text-align:center;vertical-align:middle;font-family:${FONT.mono};font-weight:700;font-size:14px;color:${COLOR.surface};">${escapeHtml(EMAIL_BRANDING.monogram)}</td>
      <td style="padding-left:14px;font-family:${FONT.mono};border-left:1px solid ${COLOR.border};">
        <div style="font-size:12px;font-weight:700;letter-spacing:2px;color:${COLOR.ink};line-height:1;">${nonBreaking(escapeHtml(EMAIL_BRANDING.wordmark))}</div>
        <div style="font-size:9px;font-weight:600;letter-spacing:2px;color:${COLOR.subtle};line-height:1;padding-top:5px;">${nonBreaking(escapeHtml(EMAIL_BRANDING.tagline))}</div>
      </td>
    </tr></table>
  </td></tr>

  <!-- Titel -->
  <tr><td class="px" style="padding:38px 46px 0 46px;font-family:${FONT.mono};font-size:11px;font-weight:700;letter-spacing:3px;color:${COLOR.accent};text-transform:uppercase;">Reparaturauftrag · Eingangsbestätigung</td></tr>
  <tr><td class="px" style="padding:12px 46px 0 46px;font-family:${FONT.sans};font-size:27px;font-weight:800;letter-spacing:-.5px;line-height:1.15;color:${COLOR.ink};">Vielen Dank — wir haben alles.</td></tr>

  <tr><td class="px" style="padding:16px 46px 0 46px;font-family:${FONT.sans};font-size:15.5px;line-height:1.62;color:${COLOR.text};">
    Guten Tag ${escapeHtml(data.customerName)},<br /><br />
    ${escapeHtml(intro)}
  </td></tr>

  <!-- Auftragsübersicht -->
  <tr><td class="px" style="padding:32px 46px 0 46px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${COLOR.border};border-radius:6px;">
      <tr><td colspan="2" style="padding:14px 22px;background:${COLOR.panel};border-bottom:1px solid ${COLOR.border};border-radius:6px 6px 0 0;font-family:${FONT.mono};font-size:11px;font-weight:700;letter-spacing:2px;color:${COLOR.muted};text-transform:uppercase;">Auftragsübersicht</td></tr>
      <tr>
        <td style="padding:15px 22px;border-bottom:1px solid ${COLOR.hairline};font-family:${FONT.sans};font-size:14px;color:${COLOR.muted};width:44%;">Auftragsnummer</td>
        <td align="right" style="padding:15px 22px;border-bottom:1px solid ${COLOR.hairline};font-family:${FONT.mono};font-size:15px;font-weight:700;letter-spacing:.5px;color:${COLOR.ink};">${nonBreaking(escapeHtml(data.onlineOrderNumber))}</td>
      </tr>
      <tr>
        <td style="padding:15px 22px;border-bottom:1px solid ${COLOR.hairline};font-family:${FONT.sans};font-size:14px;color:${COLOR.muted};">Gerät</td>
        <td align="right" style="padding:15px 22px;border-bottom:1px solid ${COLOR.hairline};font-family:${FONT.sans};font-size:15px;font-weight:700;color:${COLOR.ink};">${escapeHtml(data.device)}</td>
      </tr>
      <tr>
        <td style="padding:15px 22px;font-family:${FONT.sans};font-size:14px;color:${COLOR.muted};">Status</td>
        <td align="right" style="padding:15px 22px;font-family:${FONT.sans};font-size:13px;font-weight:700;color:${COLOR.accent};">${created ? 'Eingegangen — Label erstellt' : 'Eingegangen — Label folgt'}</td>
      </tr>
    </table>
  </td></tr>

  <!-- DHL-Retourenlabel -->
  <tr><td class="px" style="padding:22px 46px 0 46px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLOR.panel};border:1px solid ${COLOR.border};border-left:4px solid ${COLOR.accent};border-radius:6px;">
      <tr><td style="padding:20px 24px;">
${created ? renderShipmentBlock(shipmentNumber) : renderManualBlock()}
      </td></tr>
    </table>
  </td></tr>

  <!-- Schritte -->
  <tr><td class="px" style="padding:34px 46px 0 46px;font-family:${FONT.mono};font-size:11px;font-weight:700;letter-spacing:2px;color:${COLOR.accent};text-transform:uppercase;">So geht's weiter</td></tr>
  <tr><td class="px" style="padding:16px 46px 0 46px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-family:${FONT.sans};">
${renderSteps(created ? CREATED_STEPS : MANUAL_STEPS)}
    </table>
  </td></tr>

  <!-- Rückfragen -->
  <tr><td class="px" style="padding:30px 46px 40px 46px;font-family:${FONT.sans};font-size:14.5px;line-height:1.6;color:${COLOR.text};">
    Bei Rückfragen antworten Sie einfach auf diese E-Mail.<br /><br />
    <span style="color:${COLOR.ink};font-weight:700;">${escapeHtml(EMAIL_BRANDING.signature)}</span>
  </td></tr>

  <!-- FOOTER -->
  <tr><td class="px" style="padding:22px 46px;border-top:1px solid ${COLOR.hairline};background:${COLOR.panel};border-radius:0 0 8px 8px;font-family:${FONT.sans};font-size:11px;line-height:1.7;color:${COLOR.subtle};">
    ${escapeHtml(
      `${EMAIL_BRANDING.legalName} · ${EMAIL_BRANDING.street} · ${EMAIL_BRANDING.city} · Tel. ${EMAIL_BRANDING.phone}`,
    )}<br />
    <a href="${escapeHtml(EMAIL_BRANDING.imprintUrl)}" style="color:${COLOR.subtle};text-decoration:underline;">Impressum</a> · <a href="${escapeHtml(EMAIL_BRANDING.privacyUrl)}" style="color:${COLOR.subtle};text-decoration:underline;">Datenschutz</a>
  </td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}

function renderShipmentBlock(shipmentNumber: string): string {
  const tracking = dhlTrackingUrl(shipmentNumber);
  return `        <div style="font-family:${FONT.mono};font-size:11px;font-weight:700;letter-spacing:2px;color:${COLOR.accent};text-transform:uppercase;">DHL-Retourenlabel · PDF im Anhang</div>
        <div style="font-family:${FONT.mono};font-size:22px;font-weight:700;letter-spacing:1px;color:${COLOR.ink};padding-top:12px;">${nonBreaking(escapeHtml(groupShipmentNumber(shipmentNumber)))}</div>
        <div style="font-family:${FONT.sans};font-size:12px;color:${COLOR.muted};padding-top:4px;">Sendungsnummer</div>
        <div style="padding-top:14px;font-family:${FONT.sans};font-size:14px;"><a href="${escapeHtml(tracking)}" style="color:${COLOR.accent};font-weight:700;">Sendung verfolgen →</a></div>`;
}

function renderManualBlock(): string {
  return `        <div style="font-family:${FONT.mono};font-size:11px;font-weight:700;letter-spacing:2px;color:${COLOR.accent};text-transform:uppercase;">DHL-Retourenlabel · wird nachgereicht</div>
        <div style="font-family:${FONT.sans};font-size:15px;line-height:1.55;color:${COLOR.inkSoft};padding-top:12px;">Wir erstellen Ihr Retourenlabel von Hand und senden es Ihnen kurzfristig per E-Mail zu — Sie müssen nichts weiter tun.</div>`;
}

function renderSteps(steps: Step[]): string {
  return steps
    .map((step, index) => {
      const last = index === steps.length - 1;
      const detail = step.detail ? ` — ${step.detail}` : '';
      return `      <tr>
        <td width="30" valign="top" style="font-family:${FONT.mono};font-size:15px;font-weight:700;color:${COLOR.accent};line-height:1.4;">${String(index + 1).padStart(2, '0')}</td>
        <td valign="top" style="padding:0 0 ${last ? '2px' : '16px'} 10px;font-family:${FONT.sans};font-size:15px;line-height:1.5;color:${COLOR.inkSoft};"><b>${escapeHtml(step.title)}</b>${escapeHtml(detail)}</td>
      </tr>`;
    })
    .join('\n');
}

function renderText(data: TemplateData): string {
  const shipmentNumber = data.shipmentNumber;
  const created = shipmentNumber !== undefined;
  const lines = [
    `Guten Tag ${data.customerName},`,
    '',
    `vielen Dank für Ihren Reparaturauftrag ${data.onlineOrderNumber}.`,
  ];

  if (created) {
    lines.push(
      'Ihr DHL-Retourenlabel finden Sie als PDF im Anhang.',
      `Sendungsnummer: ${shipmentNumber}`,
      `Sendung verfolgen: ${dhlTrackingUrl(shipmentNumber)}`,
    );
  } else {
    lines.push('Ihr DHL-Retourenlabel wird kurzfristig per E-Mail nachgereicht.');
  }

  lines.push(
    '',
    'Auftragsübersicht',
    `Auftragsnummer: ${data.onlineOrderNumber}`,
    `Gerät: ${data.device}`,
    `Status: ${created ? 'Eingegangen — Label erstellt' : 'Eingegangen — Label folgt'}`,
    '',
    "So geht's weiter",
    ...(created ? CREATED_STEPS : MANUAL_STEPS).map(
      (step, index) =>
        `${String(index + 1).padStart(2, '0')} ${step.title}${step.detail ? ` — ${step.detail}` : ''}`,
    ),
    '',
    'Bei Rückfragen antworten Sie bitte auf diese E-Mail.',
    '',
    EMAIL_BRANDING.signature,
  );

  return lines.join('\n');
}

function deviceLabel(device: CustomerLabelEmailDevice): string {
  const parts = [DEVICE_LABELS[device.type], device.manufacturer];
  if (device.model) parts.push(device.model);
  return parts.join(' · ');
}

/** „999993953502" → „999 993 953 502" wie in der Design-Vorlage. */
function groupShipmentNumber(shipmentNumber: string): string {
  return shipmentNumber.replace(/\s+/g, '').replace(/(.{3})(?=.)/g, '$1 ');
}
