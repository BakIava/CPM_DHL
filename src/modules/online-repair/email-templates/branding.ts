/**
 * Absenderunabhängige Stammdaten für alle Kunden-E-Mails.
 * Wird von den Templates gelesen, damit Adresse und Rechtstexte nur an einer Stelle stehen.
 */
export const EMAIL_BRANDING = {
  monogram: 'CP',
  wordmark: 'COMPUTER PLANET',
  tagline: 'MAINZ · SEIT 2007',
  signature: 'Computer Planet Mainz',
  legalName: 'Computer Planet Mainz e.K.',
  street: 'Boppstraße 28',
  city: '55118 Mainz',
  phone: '06131 5531473',
  imprintUrl: 'https://www.computer-planet-mainz.de/impressum',
  privacyUrl: 'https://www.computer-planet-mainz.de/datenschutz',
} as const;

const DHL_TRACKING_BASE_URL =
  'https://www.dhl.de/de/privatkunden/pakete-empfangen/verfolgen.html';

export function dhlTrackingUrl(shipmentNumber: string): string {
  return `${DHL_TRACKING_BASE_URL}?piececode=${encodeURIComponent(shipmentNumber)}`;
}
