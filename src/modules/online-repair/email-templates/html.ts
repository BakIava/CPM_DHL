const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Maskiert Kunden- und Auftragsdaten, bevor sie in das E-Mail-Markup eingesetzt werden. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]!);
}

/** Ersetzt Leerzeichen durch geschützte Leerzeichen, damit Werte nicht umbrechen. */
export function nonBreaking(value: string): string {
  return value.replace(/ /g, '&nbsp;');
}
