import { t as translate } from "nsh/i18n";
export type Side = "buy" | "sell";
export type NativeInterval = "1m" | "15m" | "1h" | "4h" | "1d";
export type Interval = NativeInterval | "5m" | "30m";
export const minutes = { "1m": 1, "5m": 5, "15m": 15, "30m": 30, "1h": 60, "4h": 240, "1d": 1440 };
export type Candle = [string, string, string, string, string];
export interface Credentials { apiKey: string; secret: string; passphrase: string }
export interface Instrument {
  symbol: string; symbolCategory: string; digits: string; enable: string; minVolume: string;
  maxVolume: string; stepVolume: string; tickSize: string; stopLevel: string; contractSize: string;
}
export interface MarketListing {
  symbol: string;
  digits: string;
  rule?: Instrument;
}
export interface Ticker {
  symbol: string; quoteTime: string; ask1: string; bid1: string;
  askOpenPriceChange: string; bidOpenPriceChange: string; highPrice: string; lowPrice: string;
}
export interface Funds {
  currency: string; balance: string; equity: string; marginFree: string; marginUsed: string; pnl: string;
}
export interface PlaceOrder {
  symbol: string; orderType: "market" | "limit"; side: Side; qty: string;
  price?: string; takeProfit?: string; stopLoss?: string;
}
export interface ModifyOrder {
  orderId: string; price?: string; takeProfit?: string; stopLoss?: string;
}
export interface PositionProtection {
  takeProfit?: string; stopLoss?: string;
}
export interface Order extends PlaceOrder { orderId: string; trxId: string; price: string }
export interface HistoricalOrder extends Omit<Order, "trxId"> { trxId?: string; status: "partially_filled" | "filled" | "cancelled"; cumExecQty: string }
export interface Position {
  positionId: string; symbol: string; side: Side; qty: string; openPrice: string;
  takeProfit?: string; stopLoss?: string;
  unrealizedPnl: string; totalProfit: string;
}
export interface ClosedTrade {
  id: string; orderId: string; symbol: string; qty: string; openPrice: string; closePrice: string;
  netPnl: string; time: number;
}
export interface ClosedTradePage { trades: ClosedTrade[]; nextCursor?: string }
export interface HistoryQuery { limit?: number; pageNo?: number; cursor?: string; startTime?: number; endTime?: number }
export interface CfdApi {
  instruments(): Promise<Instrument[]>;
  tickers(symbol?: string): Promise<Ticker[]>;
  candles(symbol: string, interval: NativeInterval, side: Side, endTime?: number): Promise<Candle[]>;
  funds(): Promise<Funds>;
  positions(): Promise<Position[]>;
  orders(symbol: string): Promise<Order[]>;
  history(symbol: string, query?: HistoryQuery): Promise<HistoricalOrder[]>;
  closedTrades(startTime: number, endTime: number, cursor?: string): Promise<ClosedTradePage>;
  place(order: PlaceOrder): Promise<{ trxId: string }>;
  modify(order: ModifyOrder): Promise<{ orderId: string }>;
  cancel(orderId: string): Promise<null>;
  close(positionId: string, qty: string): Promise<null>;
}

export class BitgetError extends Error {
  constructor(readonly code: string, message: string, readonly uncertain = false) { super(message); }
}

// Scale once, keeping checks on price increments, lot steps and stop distances exact.
const precision = 24;
const scale = 10n ** BigInt(precision);
export function units(value: string): bigint {
  if (typeof value !== "string" || !/^\d{1,30}(\.\d{1,24})?$/.test(value)) throw new Error(translate("validation.decimal"));
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * scale + BigInt(fraction.padEnd(precision, "0"));
}
export function decimal(value: bigint): string {
  if (value < 0n) return "-" + decimal(-value);
  const fraction = (value % scale).toString().padStart(precision, "0").replace(/0+$/, "");
  return (value / scale).toString() + (fraction ? "." + fraction : "");
}
function checkVolume(qty: string, instrument: Instrument) {
  const value = units(qty), min = units(instrument.minVolume), step = units(instrument.stepVolume);
  if (value <= 0n || value < min || value > units(instrument.maxVolume)) throw new Error(translate("validation.qtyRange"));
  if (step === 0n || (value - min) % step !== 0n) throw new Error(translate("validation.qtyStep", { stepVolume: instrument.stepVolume }));
}
export function validateClose(position: Position, qty: string, instrument?: Instrument) {
  if (instrument && (instrument.symbol !== position.symbol || !["1", "2"].includes(instrument.enable))) throw new Error(translate("validation.suspended"));
  const quantity = units(qty), held = units(position.qty);
  if (quantity <= 0n || quantity > held) throw new Error(translate("validation.closeQty"));
  if (instrument && quantity !== held) {
    checkVolume(qty, instrument);
    if (held - quantity < units(instrument.minVolume)) throw new Error(translate("validation.remainingQty"));
  }
}
export const quoteMaxAge = 60_000;
export function isStale(ticker: Ticker, now = Date.now()) {
  const age = now - Number(ticker.quoteTime);
  return !Number.isFinite(age) || age > quoteMaxAge || age < -5_000;
}
export function validateOrder(order: PlaceOrder, instrument: Instrument | undefined, quote: Ticker, now = Date.now()) {
  if ((instrument && order.symbol !== instrument.symbol) || order.symbol !== quote.symbol) throw new Error(translate("validation.symbolMismatch"));
  if (instrument && instrument.enable !== "2") throw new Error(instrument.enable === "1" ? translate("validation.closeOnly") : translate("validation.suspended"));
  if (isStale(quote, now)) throw new Error(translate("validation.stale"));
  if (!["buy", "sell"].includes(order.side) || !["market", "limit"].includes(order.orderType)) throw new Error(translate("validation.sideOrType"));
  if (instrument) checkVolume(order.qty, instrument);
  else if (units(order.qty) <= 0n) throw new Error(translate("validation.positiveQty"));
  validatePrices(order, instrument, quote);
}

function validatePrices(order: Pick<PlaceOrder, "orderType" | "side" | "price" | "takeProfit" | "stopLoss">, instrument: Instrument | undefined, quote: Ticker) {
  const digits = Number(instrument?.digits ?? 0);
  const tick = instrument ? units(instrument.tickSize) : undefined;
  if (!Number.isInteger(digits) || digits < 0 || digits > precision || tick === 0n) throw new Error(translate("validation.precision"));
  function price(value: string) {
    const p = units(value);
    if (p <= 0n) throw new Error(translate("validation.positivePrice"));
    if (tick !== undefined && (p % tick !== 0n || p % (scale / 10n ** BigInt(digits)) !== 0n)) {
      throw new Error(translate("validation.priceStep", { tickSize: instrument?.tickSize }));
    }
    return p;
  }
  const buy = order.side === "buy", bid = units(quote.bid1), ask = units(quote.ask1);
  if (bid === 0n || ask < bid) throw new Error(translate("validation.bidAsk"));
  const limit = order.orderType === "limit";
  if (!limit && order.price !== undefined) throw new Error(translate("validation.marketPrice"));
  const reference = limit ? price(order.price ?? "") : buy ? bid : ask;
  const distance = instrument ? units(instrument.stopLevel) / 10n ** BigInt(digits) : 0n;
  for (const [value, above] of [[order.takeProfit, buy], [order.stopLoss, !buy]] as const) {
    if (value === undefined) continue;
    const p = price(value), gap = above ? p - reference : reference - p;
    if (gap <= 0n || gap < distance) throw new Error(translate("validation.stops"));
  }
}
export function validateProtection(
  position: Position,
  protection: PositionProtection,
  instrument: Instrument | undefined,
  quote: Ticker,
  now = Date.now(),
) {
  if ((instrument && position.symbol !== instrument.symbol) || position.symbol !== quote.symbol) throw new Error(translate("validation.symbolMismatch"));
  if (instrument && !["1", "2"].includes(instrument.enable)) throw new Error(translate("validation.suspended"));
  if (isStale(quote, now)) throw new Error(translate("validation.stale"));
  if (protection.takeProfit === undefined && protection.stopLoss === undefined) throw new Error(translate("protection.required"));
  validatePrices(
    { orderType: "market", side: position.side, takeProfit: protection.takeProfit, stopLoss: protection.stopLoss },
    instrument,
    quote,
  );
}
export function checkHistory(query: HistoryQuery, now: number) {
  const { limit = 10, pageNo = 1, cursor, startTime, endTime } = query;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(pageNo) || pageNo < 1 || (pageNo > 1 && !cursor)) throw new Error(translate("validation.historyPage"));
  const day = 86_400_000;
  const end = endTime ?? now, start = startTime ?? end - 30 * day;
  if (![start, end].every(Number.isSafeInteger) || end > now || start < now - 90 * day || end < start || end - start > 30 * day) throw new Error(translate("validation.historyRange"));
  return { limit, pageNo, cursor, startTime: start, endTime: end };
}
