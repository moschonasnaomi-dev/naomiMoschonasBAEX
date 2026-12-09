/**
 * Hulpfuncties voor veilige CSV-generatie en bestandsdownloads in de browser.
 *
 * Wordt gebruikt voor compliance-exports (badgeowners en toegangslogs).
 */

/**
 * Escapet een celwaarde volgens RFC-4180 én voorkomt Excel Formula Injection (CWE-1236)
 * door waarden die starten met `=`, `+`, `-`, `@` (al dan niet met voorloopspaties), tab of CR
 * te prefixen met een apostrof.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[\t\r\n ]*[=+\-@]|^[\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Bouwt een complete CSV-string op met UTF-8 BOM (`\uFEFF`) en Windows-regeleinden (`\r\n`)
 * zodat Microsoft Excel speciale tekens (accenten) en kolommen direct goed inleest.
 */
export function buildCsvContent(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * Start een browser-download vanuit een tekststring via een tijdelijke Blob-URL
 * en ruimt de object-URL daarna weer op om geheugenlekken te voorkomen.
 */
export function triggerCsvDownload(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
