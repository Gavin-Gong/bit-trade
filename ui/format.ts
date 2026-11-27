import { t as translate } from "nsh/i18n";
import { decimal, isStale, units } from "../cfd/model";
import type { HistoricalOrder, Instrument, Ticker } from "../cfd/model";
import type { TradeResult } from "../cfd/session";

export function formatFixed(value: string | undefined, digits: number): string {
  if (value === undefined || value === "") return "--";
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  return num.toFixed(Math.max(0, Math.min(8, digits)));
}

export function formatMoney(value: string | undefined, digits = 2): string {
  if (value === undefined || value === "") return "--";
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  const sign = num < 0 ? "-" : "";
  const abs = Math.abs(num).toFixed(digits);
  const [whole, frac] = abs.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${sign}${grouped}.${frac}` : `${sign}${grouped}`;
}

export function formatSignedMoney(value: string | undefined, digits = 2): string {
  if (value === undefined || value === "") return "--";
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  const formatted = formatMoney(Math.abs(num).toFixed(digits), digits);
  if (num > 0) return `+${formatted}`;
  if (num < 0) return `-${formatted}`;
  return formatted;
}

export function formatPercent(change: string | undefined): string {
  if (change === undefined || change === "") return "--";
  const num = Number(change);
  if (!Number.isFinite(num)) return "--";
  const pct = (num * 100).toFixed(2);
  return num > 0 ? `+${pct}%` : `${pct}%`;
}

export function formatSpread(ticker: Ticker | undefined, instrument: Instrument | undefined): string {
  if (!ticker) return "--";
  try {
    const diff = units(ticker.ask1) - units(ticker.bid1);
    if (diff < 0n) return "--";
    if (!instrument) return decimal(diff);
    const tick = units(instrument.tickSize);
    if (tick > 0n) {
      const points = Number(diff / tick);
      const exact = decimal(diff);
      return translate("quote.spreadPoints", { exact, points });
    }
    return decimal(diff);
  } catch {
    return "--";
  }
}

export function formatClockTime(ts: string | number | undefined): string {
  if (ts === undefined || ts === "") return "--:--:--";
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return "--:--:--";
  const d = new Date(num);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatShortDateTime(ts: string | number | undefined): string {
  if (ts === undefined || ts === "") return "--";
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return "--";
  const d = new Date(num);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export type SymbolCategory = "favorites" | "metals" | "indices" | "energy" | "agriculture" | "forex";

export const SYMBOL_CATEGORIES: { id: SymbolCategory; label: string }[] = [
  { id: "favorites", label: "category.favorites" },
  { id: "metals", label: "category.metals" },
  { id: "indices", label: "category.indices" },
  { id: "energy", label: "category.energy" },
  { id: "agriculture", label: "category.agriculture" },
  { id: "forex", label: "category.forex" },
];

const FIAT_CODES = new Set([
  "USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD",
  "CNH", "CNY", "HKD", "SGD", "SEK", "NOK", "DKK", "MXN",
  "ZAR", "TRY", "PLN", "CZK", "HUF", "ILS", "THB", "KRW",
  "BRL", "CLP", "COP", "IDR", "INR", "TWD",
]);

export function categorizeSymbol(symbol: string, symbolCategory?: string): SymbolCategory | undefined {
  const base = symbol.split(".")[0].toUpperCase();
  const cat = (symbolCategory ?? "").toUpperCase();

  if (
    /^(XAU|XAG|XPT|XPD|XCU|XAL|XPB|XZN|GOLD|SILVER|COPPER|PLATINUM|PALLADIUM)/.test(base) ||
    /METAL|GOLD|SILVER|XAU|XAG/.test(cat)
  ) {
    return "metals";
  }

  if (
    /^(USOIL|UKOIL|USOUSD|UKOUSD|XTI|XBR|XNG|WTI|BRENT|NGAS|NATGAS|CRUDE|OIL|GAS)/.test(base) ||
    base === "NG" || /OIL|ENERG|GAS/.test(cat)
  ) {
    return "energy";
  }

  if (
    /^(CORN|WHEAT|SOY|COFFEE|SUGAR|COTTON|COCOA)/.test(base) ||
    base === "OJ" || /AGRI|SOFT/.test(cat)
  ) {
    return "agriculture";
  }

  if (
    /^(US30|US500|US100|US2000|SPX|SP500|NAS100|USTEC|NDX|DJI|DJ30|UK100|FTSE|GER40|GER30|DE40|DAX|JPN225|JP225|NI225|NIKKEI|HK50|HSI|AUS200|ASX200|FRA40|CAC40|EU50|STOXX|ESP35|CN50|CHINA50|A50|VIX|DXY|EUSTX50|HSTECH|NETH25|SG20|SWI20|TWRICC)/.test(base) ||
    /INDEX|INDICES/.test(cat)
  ) {
    return "indices";
  }

  if (base.length === 6 && FIAT_CODES.has(base.slice(0, 3)) && FIAT_CODES.has(base.slice(3, 6))) {
    return "forex";
  }
  if (/FOREX|FX/.test(cat)) {
    return "forex";
  }

  return undefined;
}

export function pickDefaultSymbol(listings: { symbol: string; rule?: Instrument }[]): {
  category: SymbolCategory;
  symbol: string;
} {
  if (!listings.length) return { category: "metals", symbol: "" };
  const metals = listings.filter((item) => categorizeSymbol(item.symbol, item.rule?.symbolCategory) === "metals");
  const xau = metals.find((item) => item.symbol.toUpperCase().startsWith("XAU"));
  if (xau) return { category: "metals", symbol: xau.symbol };
  if (metals.length) return { category: "metals", symbol: metals[0].symbol };
  const first = listings[0];
  return { category: categorizeSymbol(first.symbol, first.rule?.symbolCategory) ?? "favorites", symbol: first.symbol };
}

export function symbolSubtitle(symbolOrInstrument: string | Instrument): string {
  const raw = typeof symbolOrInstrument === "string" ? symbolOrInstrument : symbolOrInstrument.symbol;
  const base = raw.split(".")[0].toUpperCase();
  const labels: Record<string, string> = {
    XAUUSD: "symbol.gold",
    XAGUSD: "symbol.silver",
    XPTUSD: "symbol.platinum",
    XPDUSD: "symbol.palladium",
    NAS100: "symbol.nasdaq",
    USTEC: "symbol.nasdaq",
    US500: "symbol.sp500",
    SPX500: "symbol.sp500",
    US30: "symbol.dow",
    GER40: "symbol.dax",
    UK100: "symbol.ftse",
    JPN225: "symbol.nikkei",
    HK50: "symbol.hangSeng",
    EURUSD: "symbol.eurUsd",
    GBPUSD: "symbol.gbpUsd",
    USDJPY: "symbol.usdJpy",
    AUDUSD: "symbol.audUsd",
    USDCAD: "symbol.usdCad",
    USDCHF: "symbol.usdChf",
    NZDUSD: "symbol.nzdUsd",
    EURGBP: "symbol.eurGbp",
    EURJPY: "symbol.eurJpy",
    GBPJPY: "symbol.gbpJpy",
    USOIL: "symbol.wti",
    USOUSD: "symbol.wti",
    UKOIL: "symbol.brent",
    UKOUSD: "symbol.brent",
    XNGUSD: "symbol.naturalGas",
    NGAS: "symbol.naturalGas",
  };
  if (labels[base]) return translate(labels[base]);
  if (typeof symbolOrInstrument !== "string" && symbolOrInstrument.symbolCategory) {
    return symbolOrInstrument.symbolCategory;
  }
  return base;
}

export function enableLabel(enable?: string): { text: string; tone: "ok" | "warn" | "danger" } {
  if (enable === "2") return { text: translate("market.tradable"), tone: "ok" };
  if (enable === "1") return { text: translate("market.closeOnly"), tone: "warn" };
  return { text: translate("market.suspended"), tone: "danger" };
}

export function orderStatusLabel(status: HistoricalOrder["status"] | TradeResult["status"]): string {
  switch (status) {
    case "open": return translate("status.open");
    case "filled": return translate("status.filled");
    case "partially_filled": return translate("status.partial");
    case "cancelled": return translate("status.cancelled");
    case "closed": return translate("activity.closed");
    case "reduced": return translate("status.reduced");
    case "updated": return translate("status.protectionUpdated");
    case "submitted": return translate("status.submitted");
    case "unconfirmed": return translate("status.unconfirmed");
  }
}

export function isQuoteFresh(ticker: Ticker | undefined, now = Date.now()): boolean {
  return ticker !== undefined && !isStale(ticker, now);
}

export function stepDecimal(current: string, step: string, delta: 1 | -1, min: string, max: string): string {
  try {
    const stepU = units(step);
    const minU = units(min);
    const maxU = units(max);
    const baseU = current.trim() ? units(current.trim()) : minU;
    let next = delta > 0 ? baseU + stepU : baseU - stepU;
    if (next < minU) next = minU;
    if (next > maxU) next = maxU;
    return decimal(next);
  } catch {
    return min;
  }
}

export function fractionCloseQty(heldQty: string, numerator: bigint, denominator: bigint, instrument: Instrument): string {
  try {
    const held = units(heldQty);
    if (numerator === denominator) return heldQty;
    const min = units(instrument.minVolume);
    const step = units(instrument.stepVolume);
    const raw = (held * numerator) / denominator;
    if (raw < min) return decimal(min);
    const steps = (raw - min) / step;
    const snapped = min + steps * step;
    if (snapped >= held) return heldQty;
    if (held - snapped < min) return heldQty;
    return decimal(snapped);
  } catch {
    return heldQty;
  }
}

export function formatTradeSummary(result: TradeResult): string {
  const label = orderStatusLabel(result.status);
  const parts = [`${result.symbol} · ${label}`];
  if (result.remainingQty !== undefined) parts.push(translate("trade.remaining", { remainingQty: result.remainingQty }));
  if (result.orderId) parts.push(translate("trade.orderId", { orderId: result.orderId }));
  if (result.trxId) parts.push(translate("trade.requestId", { trxId: result.trxId }));
  if (result.positionId) parts.push(translate("trade.positionId", { positionId: result.positionId }));
  return parts.join(" · ");
}

export function isPermissionError(message: string): boolean {
  return message.includes("权限") || /permission|credential/i.test(message) || message.includes("40008") || message.includes("40009") || message.includes("凭证");
}
