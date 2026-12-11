import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  convert, parseCSV, detectDelimiter, parseNumber, parseDateTime, parseSide,
  pointValue, futuresRoot, tradesToCSV, summary,
} from '../src/index.js';

const example = name => readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8');

test('CSV: delimiters, quotes, BOM', () => {
  assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(detectDelimiter('a\tb\n1\t2'), '\t');
  assert.deepEqual(parseCSV('﻿a,b\n"x, y","he said ""hi"""\n\n'), [['a', 'b'], ['x, y', 'he said "hi"']]);
});

test('numbers in many formats', () => {
  assert.equal(parseNumber('1,234.50'), 1234.5);
  assert.equal(parseNumber('1.234,50'), 1234.5);
  assert.equal(parseNumber('$(12.50)'), -12.5);
  assert.equal(parseNumber('-12,5'), -12.5);
  assert.equal(parseNumber('12.5-'), -12.5);
  assert.ok(Number.isNaN(parseNumber('')));
});

test('dates in many formats', () => {
  assert.equal(parseDateTime('2026-11-27T14:30:05Z'), '2026-11-27 14:30:05');
  assert.equal(parseDateTime('11/27/2026 2:30:05 PM'), '2026-11-27 14:30:05');
  assert.equal(parseDateTime('27.11.2026 14:30'), '2026-11-27 14:30:00');
  assert.equal(parseDateTime('03/04/2026 09:00', true), '2026-04-03 09:00:00');
  assert.equal(parseDateTime('20261127;143005'), '2026-11-27 14:30:05');
  assert.equal(parseDateTime('not a date'), null);
});

test('sides and point values', () => {
  assert.equal(parseSide('Buy'), 'BUY');
  assert.equal(parseSide('SLD'), 'SELL');
  assert.equal(parseSide('Vendita'), 'SELL');
  assert.equal(futuresRoot('MNQZ6'), 'MNQ');
  assert.equal(futuresRoot('/ESZ26'), 'ES');
  assert.equal(futuresRoot('NQ 12-26'), 'NQ');
  assert.equal(futuresRoot('AAPL'), null);
  assert.equal(pointValue('NQZ2026'), 20);
  assert.equal(pointValue('EURUSD'), 100000);
  assert.equal(pointValue('EURGBP'), null);
  assert.equal(pointValue('AAPL'), 1);
  assert.equal(pointValue('XYZ', { XYZ: 7 }), 7);
});

test('fills: Tradovate-style orders become FIFO trades with fees', () => {
  const { format, trades, warnings } = convert(example('tradovate-orders.csv'));
  assert.equal(format, 'fills');
  assert.equal(trades.length, 3);
  assert.deepEqual(trades.map(t => [t.symbol, t.side, t.quantity, t.grossPnl]), [
    ['MNQZ6', 'LONG', 2, 40],
    ['MNQZ6', 'SHORT', 1, 25],
    ['ESZ6', 'LONG', 1, -125],
  ]);
  assert.equal(summary(trades).netPnl, 40 + 25 - 125 - trades.reduce((s, t) => s + t.fees, 0));
  assert.deepEqual(warnings, []);
});

test('fills: partial exits and reversals', () => {
  const csv = 'Symbol,Side,Qty,Price,Time\nNQZ6,Buy,3,100,2026-11-27 10:00\nNQZ6,Sell,1,101,2026-11-27 10:01\nNQZ6,Sell,4,102,2026-11-27 10:02\nNQZ6,Buy,2,101,2026-11-27 10:03\n';
  const { trades, warnings } = convert(csv);
  assert.deepEqual(trades.map(t => [t.side, t.quantity, t.grossPnl]), [['LONG', 1, 20], ['LONG', 2, 80], ['SHORT', 2, 40]]);
  assert.ok(!warnings.some(w => /still open/.test(w)));
});

test('fills: open positions, cancelled orders and unknown symbols are reported', () => {
  const csv = 'Symbol,Side,Qty,Price,Time,Status\nNQZ6,Buy,1,100,2026-11-27 10:00,Filled\nNQZ6,Sell,1,90,2026-11-27 10:01,Canceled\nEURGBP,Buy,1,0.85,2026-11-27 10:02,Filled\n';
  const { trades, warnings } = convert(csv);
  assert.equal(trades.length, 0);
  assert.ok(warnings.some(w => /EURGBP/.test(w)));
  assert.ok(warnings.some(w => /NQZ6: position still open/.test(w)));
});

test('trades: MetaTrader-style closed trades with European numbers', () => {
  const { format, trades } = convert(example('metatrader-history.csv'));
  assert.equal(format, 'trades');
  assert.deepEqual(trades.map(t => [t.symbol, t.side, t.netPnl]), [['EURUSD', 'LONG', 96.5], ['XAUUSD', 'SHORT', -213.5]]);
  assert.equal(trades[0].closedAt, '2026-11-27 11:15:00');
});

test('trades: P&L computed from entry and exit when missing', () => {
  const csv = 'Symbol,Direction,Qty,Entry Price,Exit Price,Exit Time\nMESZ6,Short,2,6000,5990,2026-11-27 15:00\n';
  const { trades } = convert(csv);
  assert.equal(trades[0].grossPnl, 100);
});

test('output CSV and errors', () => {
  const { trades } = convert(example('tradovate-orders.csv'));
  const csv = tradesToCSV(trades);
  assert.match(csv, /^id,symbol,side,quantity,opened_at,closed_at,entry_price,exit_price,gross_pnl,fees,net_pnl\n/);
  assert.equal(csv.trim().split('\n').length, 4);
  assert.throws(() => convert('hello\nworld'), /Unrecognised file/);
  assert.throws(() => convert('a,b'), /no data rows/);
});
