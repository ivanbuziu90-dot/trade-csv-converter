/**
 * Minimal, dependency-free CSV reader.
 * Detects the delimiter (comma, semicolon or tab), understands quoted fields
 * (with "" escapes and line breaks inside quotes) and strips a UTF-8 BOM.
 */

const DELIMITERS = [',', ';', '\t'];

/** Picks the delimiter that splits the header line into the most columns (outside quotes). */
export function detectDelimiter(text) {
  const firstLine = String(text).replace(/^﻿/, '').split(/\r?\n/).find(line => line.trim() !== '') ?? '';
  let best = ',', bestCount = 0;
  for (const delimiter of DELIMITERS) {
    let count = 0, quoted = false;
    for (const char of firstLine) {
      if (char === '"') quoted = !quoted;
      else if (char === delimiter && !quoted) count++;
    }
    if (count > bestCount) { best = delimiter; bestCount = count; }
  }
  return best;
}

/** Parses CSV text into an array of rows (arrays of strings). Empty lines are skipped. */
export function parseCSV(text, delimiter = detectDelimiter(text)) {
  const input = String(text).replace(/^﻿/, '');
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += char;
    } else if (char === '"' && field === '') quoted = true;
    else if (char === delimiter) { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(cell => cell.trim() !== '')) rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.some(cell => cell.trim() !== '')) rows.push(row);
  return rows;
}

/** Writes rows (arrays of values) as CSV, quoting only when needed. */
export function toCSV(rows) {
  const cell = value => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map(row => row.map(cell).join(',')).join('\n') + '\n';
}
