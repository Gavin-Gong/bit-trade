import { decimal, isStale, units } from "../cfd/model";
import type { HistoricalOrder, Instrument, Ticker } from "../cfd/model";
import type { PendingTrade, TradeResult } from "../cfd/session";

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

export function symbolSubtitle(instrument: Instrument): string {
  const cat = instrument.symbolCategory.toUpperCase();
  if (cat === "XAUUSD") return "现货黄金 / USD";
  if (cat === "EURUSD") return "欧元 / 美元";
  if (cat === "USOIL") return "美国原油 / USD";
  if (cat === "GBPUSD") return "英镑 / 美元";
  if (cat === "USDJPY") return "美元 / 日元";
  return `${instrument.symbolCategory} CFD`;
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
    case "pending_review": return "待核对";
  }
}

export function pendingKindLabel(kind: PendingTrade["kind"]): string {
  switch (kind) {
    case "place": return "下单";
    case "cancel": return "撤单";
    case "close": return "平仓";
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
