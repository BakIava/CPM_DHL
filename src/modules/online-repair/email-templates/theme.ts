/**
 * Farben und Schriften der Design-Vorlage „Variante 2 · Beleg / strukturiert hell".
 * E-Mail-Clients unterstützen keine CSS-Variablen, daher werden die Werte
 * beim Rendern in die Inline-Styles eingesetzt.
 */
export const COLOR = {
  page: '#eef1f5',
  surface: '#ffffff',
  panel: '#f3f6f9',
  border: '#dde4ec',
  hairline: '#eef2f6',
  ink: '#0d1b27',
  inkSoft: '#16283a',
  text: '#4a5765',
  muted: '#5b6470',
  subtle: '#8a95a2',
  accent: '#1b5c89',
} as const;

export const FONT = {
  sans: 'Arial,Helvetica,sans-serif',
  mono: "'Courier New',Courier,monospace",
} as const;
