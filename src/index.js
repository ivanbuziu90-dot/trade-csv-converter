/**
 * trade-csv-converter
 * Turns the CSV export of (almost) any broker into a clean list of closed trades.
 *
 * Two kinds of files are understood:
 *  - "trades": one row per closed trade with a P&L column (or entry and exit prices);
 *  - "fills": one row per order or execution (buy/sell, price, quantity, time). Fills are
 *    matched first-in-first-out per symbol and every closing fill becomes a closed trade.
 */
import { parseCSV, detectDelimiter, toCSV } from './csv.js';
import { pointValue, futuresRoot, forexPair, FUTURES_POINT_VALUE } from './instruments.js';

export { parseCSV, detectDelimiter, toCSV, pointValue, futuresRoot, forexPair, FUTURES_POINT_VALUE };

const norm = text => String(text || '').toLowerCase().replace(/^﻿/, '').replace(/[_\s]+/g, ' ').replace(/[^a-z0-9/#&% .()-]/g, '').trim();

/** Column names used by brokers and platforms, normalised to lower case. The first match wins. */
export const COLUMNS = Object.freeze({
  symbol: ['symbol', 'instrument', 'contract', 'ticker', 'market', 'asset', 'pair', 'product', 'item', 'security', 'underlying', 'strumento', 'simbolo'],
  side: ['side', 'b/s', 'buy/sell', 'action', 'direction', 'type', 'order side', 'market pos.', 'market position', 'position', 'operation', 'trade type', 'lato', 'direzione', 'segno', 'tipo'],
  qty: ['qty', 'quantity', 'filled qty', 'filledqty', 'filled quantity', 'size', 'volume', 'lots', 'contracts', 'amount', 'shares', 'executed', 'exec qty', 'quantita', 'qta'],
  price: ['avg fill price', 'avgprice', 'avg price', 'fill price', 'filled price', 'executed price', 't. price', 'trade price', 'price', 'execution price', 'deal price', 'prezzo'],
  time: ['fill time', 'filled time', 'execution time', 'exec time', 'date/time', 'datetime', 'timestamp', 'time', 'date', 'trade date', 'transaction time', 'data', 'ora', 'data/ora'],
  status: ['status', 'state', 'order status', 'stato'],
  id: ['fill id', 'execution id', 'exec id', 'order id', 'orderid', 'deal', 'ticket', 'trade id', 'id'],
  fees: ['commission', 'commissions', 'comm', 'comm/fee', 'fees', 'fee', 'total fees', 'costs', 'commissioni'],
  pnl: ['pnl', 'p&l', 'p/l', 'profit', 'profit/loss', 'net profit', 'realized pnl', 'realized p&l', 'realized p/l', 'gross pnl', 'net pnl', 'result', 'risultato', 'utile'],
  entryPrice: ['entry price', 'buyprice', 'buy price', 'open price', 'avg entry price', 'prezzo apertura'],
  exitPrice: ['exit price', 'sellprice', 'sell price', 'close price', 'avg exit price', 'prezzo chiusura'],
  entryTime: ['entry time', 'boughttimestamp', 'open time', 'opened', 'buy time', 'apertura'],
  exitTime: ['exit time', 'soldtimestamp', 'close time', 'closed', 'sell time', 'chiusura'],
});

/** Finds the index of every known column in a header row. */
export function findColumns(header) {
  const names = header.map(norm), used = new Set(), out = {};
  for (const [field, synonyms] of Object.entries(COLUMNS)) {
    out[field] = -1;
    for (const synonym of synonyms) {
      const index = names.findIndex((name, i) => !used.has(i) && name === synonym);
      if (index >= 0) { out[field] = index; used.add(index); break; }
    }
  }
  return out;
}

/** Reads numbers written as 1234.5, 1.234,50, 1,234.50, $(12.50), -12,5 or 12.5-. */
export function parseNumber(value) {
  let text = String(value ?? '').trim();
  if (!text) return NaN;
  let negative = false;
  text = text.replace(/[^\d.,()-]/g, '');
  if (/^\(.*\)$/.test(text)) { negative = true; text = text.slice(1, -1); }
  if (/-$/.test(text)) { negative = true; text = text.slice(0, -1); }
  text = text.replace(/[^\d.,-]/g, '');
  if (text.startsWith('-')) { negative = !negative; text = text.slice(1); }
  const lastComma = text.lastIndexOf(','), lastDot = text.lastIndexOf('.');
  if (lastComma > lastDot) text = text.replace(/\./g, '').replace(',', '.');
  else text = text.replace(/,/g, '');
  const number = Number(text);
  return Number.isFinite(number) ? (negative ? -number : number) : NaN;
}

const pad = n => String(n).padStart(2, '0');

/**
 * Reads a date and time into "YYYY-MM-DD HH:MM:SS" (the clock of the file, no time zone conversion).
 * dayFirst decides 03/04/2026 (true → 3 April, false → March 4).
 */
export function parseDateTime(value, dayFirst = false) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  let year, month, day, rest = '';
  let m = text.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T\s,]+(.*))?$/);
  if (m) { [, year, month, day] = m; rest = m[4] || ''; }
  else if ((m = text.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})(?:[T\s,]+(.*))?$/))) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    const first = a > 12 || (dayFirst && b <= 12);
    day = first ? a : b; month = first ? b : a;
    year = m[3].length === 2 ? 2000 + Number(m[3]) : m[3]; rest = m[4] || '';
  } else if (/^\d{8}([;\s-]\d{6})?$/.test(text)) { // IBKR style 20261127;101500
    year = text.slice(0, 4); month = text.slice(4, 6); day = text.slice(6, 8);
    const t = text.slice(9); if (t) rest = `${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}`;
  } else return null;
  let hours = 0, minutes = 0, seconds = 0;
  const t = rest.replace(/\s*(Z|[+-]\d{2}:?\d{2}|(?!AM$|PM$)[A-Z]{2,4})$/i, '').match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(AM|PM)?$/i);
  if (t) {
    hours = Number(t[1]); minutes = Number(t[2]); seconds = Number(t[3] || 0);
    if (t[4]) { const pm = t[4].toUpperCase() === 'PM'; if (hours === 12) hours = pm ? 12 : 0; else if (pm) hours += 12; }
  }
  const y = Number(year), mo = Number(month), d = Number(day);
  if (!(y > 1970 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && hours < 24 && minutes < 60 && seconds < 60)) return null;
  return `${y}-${pad(mo)}-${pad(d)} ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

/** Looks at all values of a date column: if any starts with a number above 12, the file is day-first. */
function guessDayFirst(rows, column) {
  if (column < 0) return false;
  for (const row of rows) {
    const m = String(row[column] || '').trim().match(/^(\d{1,2})[-./](\d{1,2})[-./]\d{2,4}/);
    if (m && Number(m[1]) > 12) return true;
    if (m && Number(m[2]) > 12) return false;
  }
  return false;
}

/** BUY / SELL / null from words used by brokers in many languages. */
export function parseSide(value) {
  const text = String(value || '').trim().toLowerCase();
  if (/^(b|buy|bot|bought|long|acquisto|compra|buy to open|buy to cover|1)$/.test(text) || /^buy\b/.test(text)) return 'BUY';
  if (/^(s|sell|sld|sold|short|vendita|vendi|sell short|sell to close|-1)$/.test(text) || /^sell\b/.test(text)) return 'SELL';
  return null;
}

const FILLED = /^(filled|fill|executed|complete|completed|done|eseguito|eseguita|partially filled|partfilled)$/i;

/**
 * Converts the text of a broker CSV into closed trades.
 * @param {string} text  the file contents
 * @param {object} [options]
 * @param {Record<string, number>} [options.pointValues]  your own USD-per-point values, by symbol or futures root
 * @param {boolean} [options.dayFirst]  force day-first dates (otherwise guessed)
 * @returns {{format: 'trades'|'fills', trades: Trade[], warnings: string[]}}
 */
export function convert(text, options = {}) {
  const rows = parseCSV(text);
  if (rows.length < 2) throw new Error('The file has no data rows.');
  const [header, ...data] = rows;
  const columns = findColumns(header);
  const hasPnl = columns.pnl >= 0 || (columns.entryPrice >= 0 && columns.exitPrice >= 0);
  const hasFills = columns.side >= 0 && columns.price >= 0 && columns.qty >= 0 && columns.symbol >= 0 && columns.time >= 0;
  if (hasPnl && columns.symbol >= 0) return convertTrades(data, columns, options);
  if (hasFills) return convertFills(data, columns, options);
  const missing = ['symbol', 'side', 'price', 'qty', 'time'].filter(field => columns[field] < 0);
  throw new Error(`Unrecognised file: no P&L column and missing ${missing.join(', ')} for orders/executions.`);
}

/** Rounds money to cents without floating point noise. */
const money = value => Math.round(value * 100) / 100;

function convertTrades(data, c, options) {
  const warnings = [], trades = [];
  const dateColumn = c.exitTime >= 0 ? c.exitTime : c.time;
  const dayFirst = options.dayFirst ?? guessDayFirst(data, dateColumn);
  data.forEach((row, i) => {
    const get = field => (c[field] >= 0 ? row[c[field]] : '');
    const symbol = String(get('symbol')).trim();
    if (!symbol) return;
    const qty = Math.abs(parseNumber(get('qty'))) || 1;
    const entry = parseNumber(get('entryPrice')), exit = parseNumber(get('exitPrice'));
    let side = parseSide(get('side'));
    side = side === 'SELL' ? 'SHORT' : side === 'BUY' ? 'LONG' : null;
    const fees = Math.abs(parseNumber(get('fees'))) || 0;
    let pnl = parseNumber(get('pnl'));
    if (!Number.isFinite(pnl) && Number.isFinite(entry) && Number.isFinite(exit)) {
      const value = pointValue(symbol, options.pointValues);
      if (value === null) { warnings.push(`Row ${i + 2}: unknown point value for ${symbol}, trade skipped.`); return; }
      pnl = (exit - entry) * qty * value * (side === 'SHORT' ? -1 : 1);
    }
    if (!Number.isFinite(pnl)) { warnings.push(`Row ${i + 2}: no P&L, trade skipped.`); return; }
    const closedAt = parseDateTime(get('exitTime') || get('time'), dayFirst);
    trades.push({
      id: String(get('id')).trim() || `row-${i + 2}`, symbol, side, quantity: qty,
      openedAt: parseDateTime(get('entryTime'), dayFirst), closedAt,
      entryPrice: Number.isFinite(entry) ? entry : null, exitPrice: Number.isFinite(exit) ? exit : null,
      grossPnl: money(pnl), fees: money(fees), netPnl: money(pnl - fees),
    });
  });
  return { format: 'trades', trades, warnings };
}

function convertFills(data, c, options) {
  const warnings = [];
  const dayFirst = options.dayFirst ?? guessDayFirst(data, c.time);
  const fills = [];
  data.forEach((row, i) => {
    const get = field => (c[field] >= 0 ? row[c[field]] : '');
    if (c.status >= 0 && String(get('status')).trim() && !FILLED.test(String(get('status')).trim())) return;
    const side = parseSide(get('side')), price = parseNumber(get('price')), rawQty = parseNumber(get('qty'));
    const qty = Math.abs(rawQty), time = parseDateTime(get('time'), dayFirst), symbol = String(get('symbol')).trim();
    if (!side || !(price > 0) || !(qty > 0) || !time || !symbol) return;
    fills.push({ row: i + 2, side: side === 'BUY' ? 1 : -1, price, qty, time, symbol, fee: Math.abs(parseNumber(get('fees'))) || 0, id: String(get('id')).trim() });
  });
  if (!fills.length) throw new Error('No filled orders found in the file.');
  fills.sort((a, b) => a.time.localeCompare(b.time) || a.row - b.row);

  const books = new Map(), trades = [], unknown = new Set(), ids = new Set();
  for (const fill of fills) {
    const value = pointValue(fill.symbol, options.pointValues);
    if (value === null) { unknown.add(fill.symbol); continue; }
    const lots = books.get(fill.symbol) || [];
    let left = fill.qty;
    while (left > 0 && lots.length && lots[0].side !== fill.side) {
      const lot = lots[0], size = Math.min(left, lot.qty);
      const long = lot.side === 1;
      const gross = (fill.price - lot.price) * size * value * (long ? 1 : -1);
      const fees = lot.fee * size / lot.qty0 + fill.fee * size / fill.qty;
      let id = `${lot.id || 'r' + lot.row}-${fill.id || 'r' + fill.row}`;
      while (ids.has(id)) id += '+';
      ids.add(id);
      trades.push({
        id, symbol: fill.symbol, side: long ? 'LONG' : 'SHORT', quantity: size,
        openedAt: lot.time, closedAt: fill.time, entryPrice: lot.price, exitPrice: fill.price,
        grossPnl: money(gross), fees: money(fees), netPnl: money(gross - fees),
      });
      lot.qty -= size; left -= size;
      if (lot.qty <= 1e-9) lots.shift();
    }
    if (left > 1e-9) lots.push({ side: fill.side, qty: left, qty0: fill.qty, price: fill.price, time: fill.time, fee: fill.fee * left / fill.qty, id: fill.id, row: fill.row });
    books.set(fill.symbol, lots);
  }
  for (const symbol of unknown) warnings.push(`Unknown point value for ${symbol}: pass it with the pointValues option. Its fills were skipped.`);
  for (const [symbol, lots] of books) if (lots.length) warnings.push(`${symbol}: position still open (${lots.reduce((s, l) => s + l.qty, 0)} not closed in this file).`);
  if (c.fees < 0) warnings.push('No commission column: fees are 0. Use a report that includes commissions for exact net P&L.');
  return { format: 'fills', trades, warnings };
}

/** The trades as CSV text with a fixed, documented header. */
export function tradesToCSV(trades) {
  const header = ['id', 'symbol', 'side', 'quantity', 'opened_at', 'closed_at', 'entry_price', 'exit_price', 'gross_pnl', 'fees', 'net_pnl'];
  return toCSV([header, ...trades.map(t => [t.id, t.symbol, t.side ?? '', t.quantity, t.openedAt ?? '', t.closedAt ?? '', t.entryPrice ?? '', t.exitPrice ?? '', t.grossPnl, t.fees, t.netPnl])]);
}

/** Totals: number of trades, wins, losses, win rate, gross, fees, net. */
export function summary(trades) {
  const wins = trades.filter(t => t.netPnl > 0).length, losses = trades.filter(t => t.netPnl < 0).length;
  const sum = key => money(trades.reduce((s, t) => s + t[key], 0));
  return { trades: trades.length, wins, losses, winRate: trades.length ? Math.round(wins / trades.length * 1000) / 10 : 0, grossPnl: sum('grossPnl'), fees: sum('fees'), netPnl: sum('netPnl') };
}
