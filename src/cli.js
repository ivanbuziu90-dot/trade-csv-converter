#!/usr/bin/env node
/**
 * trade-csv  <file.csv> [--out trades.csv] [--json] [--point SYMBOL=VALUE ...] [--day-first]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { convert, tradesToCSV, summary } from './index.js';

const HELP = `Usage: trade-csv <file.csv> [options]

Turns a broker CSV export (closed trades, or orders/executions) into closed trades.

Options:
  --out <file>          write the trades CSV to a file (default: print to the screen)
  --json                print JSON instead of CSV
  --point SYMBOL=VALUE  USD per point for a symbol the tool does not know (repeatable)
  --day-first           read dates as day/month/year
  --summary             print only the totals
  -h, --help            show this help
`;

const args = process.argv.slice(2);
if (!args.length || args.includes('-h') || args.includes('--help')) { process.stdout.write(HELP); process.exit(args.length ? 0 : 1); }

let file = null, out = null, json = false, onlySummary = false, dayFirst;
const pointValues = {};
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--out') out = args[++i];
  else if (arg === '--json') json = true;
  else if (arg === '--summary') onlySummary = true;
  else if (arg === '--day-first') dayFirst = true;
  else if (arg === '--point') {
    const [symbol, value] = String(args[++i] || '').split('=');
    if (!symbol || !Number.isFinite(Number(value))) { console.error('--point needs SYMBOL=VALUE, for example --point NQ=20'); process.exit(1); }
    pointValues[symbol.toUpperCase()] = Number(value);
  } else if (!file) file = arg;
  else { console.error(`Unknown argument: ${arg}`); process.exit(1); }
}

try {
  const result = convert(readFileSync(file, 'utf8'), { pointValues, dayFirst });
  const totals = summary(result.trades);
  for (const warning of result.warnings) console.error(`warning: ${warning}`);
  if (onlySummary) console.log(JSON.stringify(totals, null, 2));
  else {
    const text = json ? JSON.stringify({ format: result.format, summary: totals, trades: result.trades }, null, 2) + '\n' : tradesToCSV(result.trades);
    if (out) { writeFileSync(out, text); console.error(`${result.trades.length} trades written to ${out} (net ${totals.netPnl}).`); }
    else process.stdout.write(text);
  }
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exit(1);
}
