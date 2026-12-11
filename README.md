# trade-csv-converter

Turn the CSV export of **any broker** into a clean list of **closed trades** with P&L and fees.
Zero dependencies, works in Node.js 18+ and in the browser.

Every broker exports trades differently: different column names, date formats, decimal commas,
sometimes only raw orders instead of trades. This library reads them all and gives you one format.

```
id,symbol,side,quantity,opened_at,closed_at,entry_price,exit_price,gross_pnl,fees,net_pnl
1001-1002,MNQZ6,LONG,2,2026-11-27 09:31:05,2026-11-27 09:40:12,21000,21010,40,2.08,37.92
```

## What it understands

- **Closed-trade reports** (one row per trade with a P&L column, or entry and exit prices):
  MetaTrader 4/5 history, cTrader, TradeLocker, prop-firm dashboards, spreadsheets.
- **Orders and executions** (one row per fill): Tradovate, NinjaTrader, Interactive Brokers,
  Rithmic/R|Trader, Binance and others. Fills are matched **first-in-first-out** per symbol,
  including partial exits and position reversals. Cancelled and rejected orders are ignored.
- Comma, semicolon or tab separated; quoted fields; UTF-8 BOM.
- Numbers like `1,234.50`, `1.234,50`, `$(12.50)`, `12.5-`.
- Dates like `2026-11-27T14:30:05Z`, `11/27/2026 2:30 PM`, `27.11.2026 14:30`, `20261127;143005`
  (day-first is detected automatically, or forced with an option).
- Point values for 60+ futures (ES, MES, NQ, MNQ, GC, CL, 6E, ZB...), recognising contract symbols
  like `MNQZ6`, `/ESZ26`, `NQ 12-26`. Forex pairs quoted in USD, gold and silver CFDs, stocks and crypto.

## Install

```bash
npm install trade-csv-converter
```

## Command line

```bash
npx trade-csv export.csv                    # print the trades as CSV
npx trade-csv export.csv --out trades.csv   # save them
npx trade-csv export.csv --json             # JSON with totals
npx trade-csv export.csv --summary          # only totals: trades, win rate, gross, fees, net
npx trade-csv export.csv --point XYZ=50     # a symbol the tool does not know: $50 per point
```

## Library

```js
import { convert, summary, tradesToCSV } from 'trade-csv-converter';

const { format, trades, warnings } = convert(csvText, {
  pointValues: { MYCFD: 10 }, // optional: USD per point for symbols it does not know
  dayFirst: true,             // optional: force day/month/year
});

console.log(format);          // 'fills' or 'trades'
console.log(summary(trades)); // { trades, wins, losses, winRate, grossPnl, fees, netPnl }
console.log(warnings);        // open positions left, unknown symbols, missing fees...
```

Each trade:

| field | meaning |
|---|---|
| `id` | broker id, or the ids of the opening and closing fill |
| `symbol`, `side` | as in the file; `LONG` or `SHORT` |
| `quantity` | contracts, lots or shares |
| `openedAt`, `closedAt` | `YYYY-MM-DD HH:MM:SS` in the file's own clock (no time zone conversion) |
| `entryPrice`, `exitPrice` | prices |
| `grossPnl`, `fees`, `netPnl` | in the account currency, rounded to cents |

Helpers are exported too: `parseCSV`, `parseNumber`, `parseDateTime`, `parseSide`,
`pointValue`, `futuresRoot`, `FUTURES_POINT_VALUE`.

## Limits

- P&L from prices is computed in USD. Forex pairs not quoted in USD (EURGBP, USDJPY...)
  need an exchange rate: pass `pointValues`, or use a report that already has a P&L column.
- No time zone conversion: times stay as written in the file.

## Contributing

Your broker is not recognised? Open an issue with the **header row** and two or three rows
of the export (change the numbers, never post account ids). Tests: `npm test`.

## License

MIT
