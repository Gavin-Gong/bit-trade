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
      return `${exact} (${points} 点)`;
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
  { id: "favorites", label: "自选" },
  { id: "metals", label: "金属" },
  { id: "indices", label: "指数" },
  { id: "energy", label: "能源" },
  { id: "agriculture", label: "农产品" },
  { id: "forex", label: "外汇" },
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
    XAUUSD: "现货黄金",
    XAGUSD: "现货白银",
    XPTUSD: "现货铂金",
    XPDUSD: "现货钯金",
    NAS100: "纳斯达克100",
    USTEC: "纳斯达克100",
    US500: "标普500",
    SPX500: "标普500",
    US30: "道琼斯30",
    GER40: "德国DAX40",
    UK100: "英国富时100",
    JPN225: "日经225",
    HK50: "香港恒生50",
    EURUSD: "欧元/美元",
    GBPUSD: "英镑/美元",
    USDJPY: "美元/日元",
    AUDUSD: "澳元/美元",
    USDCAD: "美元/加元",
    USDCHF: "美元/瑞郎",
    NZDUSD: "纽元/美元",
    EURGBP: "欧元/英镑",
    EURJPY: "欧元/日元",
    GBPJPY: "英镑/日元",
    USOIL: "美国原油",
    USOUSD: "美国原油",
    UKOIL: "布伦特原油",
    UKOUSD: "布伦特原油",
    XNGUSD: "天然气",
    NGAS: "天然气",
  };
  if (labels[base]) return labels[base];
  if (typeof symbolOrInstrument !== "string" && symbolOrInstrument.symbolCategory) {
    return symbolOrInstrument.symbolCategory;
  }
  return base;
}

export function enableLabel(enable?: string): { text: string; tone: "ok" | "warn" | "danger" } {
  if (enable === "2") return { text: "可交易", tone: "ok" };
  if (enable === "1") return { text: "仅限平仓", tone: "warn" };
  return { text: "暂停交易", tone: "danger" };
}

export function orderStatusLabel(status: HistoricalOrder["status"] | TradeResult["status"]): string {
  switch (status) {
    case "open": return "已挂单";
    case "filled": return "已成交";
    case "partially_filled": return "部分成交";
    case "cancelled": return "已撤销";
    case "closed": return "已平仓";
    case "reduced": return "已减仓";
    case "submitted": return "已提交";
    case "unconfirmed": return "未收到确认，请查看订单和持仓";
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
  if (result.remainingQty !== undefined) parts.push(`剩余 ${result.remainingQty} 手`);
  if (result.orderId) parts.push(`订单号 ${result.orderId}`);
  if (result.trxId) parts.push(`请求号 ${result.trxId}`);
  if (result.positionId) parts.push(`持仓 ${result.positionId}`);
  return parts.join(" · ");
}

export function isPermissionError(message: string): boolean {
  return message.includes("权限") || message.includes("40008") || message.includes("40009") || message.includes("凭证");
}
