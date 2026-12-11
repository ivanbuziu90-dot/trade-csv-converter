/**
 * Dollar value of a one-point move for common instruments, so P&L can be computed from prices.
 * Futures: one contract. Forex: one standard lot (100,000 units). Stocks, ETFs, crypto: one unit.
 */

/** USD per point for one futures contract (CME, COMEX, NYMEX, CBOT). */
export const FUTURES_POINT_VALUE = Object.freeze({
  // equity indices
  ES: 50, MES: 5, NQ: 20, MNQ: 2, YM: 5, MYM: 0.5, RTY: 50, M2K: 5, EMD: 100,
  // metals
  GC: 100, MGC: 10, SI: 5000, SIL: 1000, HG: 25000, MHG: 2500, PL: 50, PA: 100,
  // energy
  CL: 1000, MCL: 100, QM: 500, NG: 10000, QG: 2500, RB: 42000, HO: 42000,
  // rates
  ZB: 1000, UB: 1000, ZN: 1000, ZF: 1000, ZT: 2000,
  // currencies
  '6E': 125000, M6E: 12500, '6B': 62500, M6B: 6250, '6J': 12500000, '6A': 100000, M6A: 10000, '6C': 100000, '6S': 125000,
  // crypto
  BTC: 5, MBT: 0.1, ETH: 50, MET: 0.1,
  // agriculture
  ZC: 50, ZS: 50, ZW: 50, LE: 400, HE: 400,
});

/** Futures month codes, used to recognise symbols like NQZ6 or ESH2026. */
const MONTH_CODES = 'FGHJKMNQUVXZ';

/**
 * Returns the futures root of a symbol, or null if it does not look like a known future.
 * Understands "NQZ6", "NQZ2026", "/ESZ26", "@ES", "MNQ 12-26", "MNQ DEC26", "6EH6".
 */
export function futuresRoot(symbol) {
  const raw = String(symbol || '').trim().toUpperCase().replace(/^[/@]/, '');
  if (!raw) return null;
  const firstWord = raw.split(/[\s.:_-]+/)[0];
  if (Object.hasOwn(FUTURES_POINT_VALUE, firstWord)) return firstWord;
  const compact = raw.replace(/[^A-Z0-9]/g, '');
  for (let length = Math.min(4, compact.length - 1); length >= 1; length--) {
    const root = compact.slice(0, length), rest = compact.slice(length);
    if (Object.hasOwn(FUTURES_POINT_VALUE, root) && new RegExp(`^[${MONTH_CODES}]\\d{1,4}$`).test(rest)) return root;
  }
  return null;
}

const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'NZD', 'CAD', 'SEK', 'NOK', 'MXN', 'ZAR', 'SGD', 'HKD'];

/** True for 6-letter forex pairs like EURUSD or EUR/USD (optionally with a broker suffix such as EURUSD.m). */
export function forexPair(symbol) {
  const compact = String(symbol || '').toUpperCase().replace(/[^A-Z]/g, '');
  const pair = compact.slice(0, 6);
  if (pair.length !== 6) return null;
  const base = pair.slice(0, 3), quote = pair.slice(3);
  return CURRENCIES.includes(base) && CURRENCIES.includes(quote) ? { base, quote } : null;
}

/**
 * USD value of a one-point move for one unit of quantity, or null when it cannot be known
 * (for example a forex pair not quoted in USD, which would need an exchange rate).
 * You can always pass your own value with the `pointValues` option of `convert`.
 */
export function pointValue(symbol, overrides = {}) {
  const upper = String(symbol || '').trim().toUpperCase();
  if (Object.hasOwn(overrides, upper)) return Number(overrides[upper]);
  const root = futuresRoot(upper);
  if (root) return Object.hasOwn(overrides, root) ? Number(overrides[root]) : FUTURES_POINT_VALUE[root];
  if (/^XAUUSD/.test(upper.replace(/[^A-Z]/g, ''))) return 100; // gold CFD, 1 lot = 100 oz
  if (/^XAGUSD/.test(upper.replace(/[^A-Z]/g, ''))) return 5000; // silver CFD, 1 lot = 5000 oz
  const fx = forexPair(upper);
  if (fx) return fx.quote === 'USD' ? 100000 : null;
  return 1; // stocks, ETFs, crypto spot, index CFDs: P&L = price difference × quantity
}
