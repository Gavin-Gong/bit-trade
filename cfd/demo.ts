import { BitgetError, checkHistory, decimal, units } from "./model";
import type { Candle, CfdApi, HistoricalOrder, Instrument, Order, Position, Ticker } from "./model";

// Deterministic local prices and a single USD account with illustrative 1:100 margin.
export function demoApi(): CfdApi {
  const samples = [
    { symbol: "XAUUSD.s", bid1: "2620.50", ask1: "2620.60", contractSize: "100", digits: "2" },
    { symbol: "EURUSD.s", bid1: "1.08512", ask1: "1.08524", contractSize: "100000", digits: "5" },
    { symbol: "USOIL.s", bid1: "76.54", ask1: "76.57", contractSize: "1000", digits: "2" },
  ];
  const instruments: Instrument[] = samples.map(s => ({ ...s, symbolCategory: s.symbol.split(".")[0],
    enable: "2", minVolume: "0.01", stepVolume: "0.01", maxVolume: "100", stopLevel: "10",
    tickSize: s.digits === "5" ? "0.00001" : "0.01" }));
  const scale = units("1"), pending: Order[] = [], held: Position[] = [];
  const history: { time: number; entry: HistoricalOrder }[] = [];
  let sequence = 1000, balance = units("10000");
  function sample(symbol: string) {
    const value = samples.find(s => s.symbol === symbol);
    if (!value) throw new Error("模拟账户没有该品种");
    return value;
  }
  function profit(position: Position, qty: string) {
    const s = sample(position.symbol);
    const difference = position.side === "buy" ? units(s.bid1) - units(position.openPrice) : units(position.openPrice) - units(s.ask1);
    return difference * units(qty) * BigInt(s.contractSize) / scale;
  }
  function margin(symbol: string, qty: string, price: string) {
    return units(qty) * units(price) * BigInt(sample(symbol).contractSize) / (100n * scale);
  }
  function account() {
    const used = held.reduce((v, p) => v + margin(p.symbol, p.qty, p.openPrice), 0n);
    const reserved = pending.reduce((v, p) => v + margin(p.symbol, p.qty, p.price), 0n);
    const pnl = held.reduce((v, p) => v + profit(p, p.qty), 0n), equity = balance + pnl;
    return { balance: decimal(balance), equity: decimal(equity), currency: "USD", pnl: decimal(pnl), marginUsed: decimal(used), marginFree: decimal(equity - used - reserved) };
  }
  function archive(entry: HistoricalOrder) { history.unshift({ time: Date.now(), entry }); }
  return {
    instruments: async () => instruments.map(s => ({ ...s })),
    async tickers(symbol) {
      return samples.filter(s => !symbol || s.symbol === symbol).map((s): Ticker => ({ ...s, quoteTime: String(Date.now()),
        bidOpenPriceChange: "0.0012", askOpenPriceChange: "0.0012", highPrice: (Number(s.bid1) * 1.004).toFixed(Number(s.digits)), lowPrice: (Number(s.bid1) * 0.996).toFixed(Number(s.digits)) }));
    },
    async candles(symbol, interval, side) {
      const s = sample(symbol), step = { "1m": 1, "15m": 15, "1h": 60, "4h": 240, "1d": 1440 }[interval] * 60_000;
      const end = Math.floor(Date.now() / step) * step, base = Number(side === "buy" ? s.ask1 : s.bid1);
      const shape = (i: number) => base * (1 + 0.001 * Math.sin(i * 0.45) + 0.0006 * Math.cos(i * 1.3));
      const format = (n: number) => n.toFixed(Number(s.digits));
      return Array.from({ length: 72 }, (_, i): Candle => {
        const open = shape(i), close = i === 71 ? base : shape(i + 1);
        return [String(end - (71 - i) * step), format(open), format(Math.max(open, close) + base * 0.0003), format(Math.min(open, close) - base * 0.0002), format(close)];
      });
    },
    funds: async () => account(),
    positions: async () => held.map(p => ({ ...p, unrealizedPnl: decimal(profit(p, p.qty)), totalProfit: decimal(profit(p, p.qty)) })),
    orders: async symbol => pending.filter(o => o.symbol === symbol).map(o => ({ ...o })),
    async history(symbol, options = {}) {
      const q = checkHistory(options, Date.now());
      const all = history.filter(h => h.entry.symbol === symbol && h.time >= q.startTime && h.time <= q.endTime);
      const offset = q.cursor ? all.findIndex(h => h.entry.orderId === q.cursor) + 1 : 0;
      if (q.cursor && !offset) return [];
      return all.slice(offset, offset + q.limit).map(h => ({ ...h.entry }));
    },
    async place(input) {
      const s = sample(input.symbol), price = input.price ?? (input.side === "buy" ? s.ask1 : s.bid1);
      const available = account().marginFree;
      if (available.startsWith("-") || units(available) < margin(input.symbol, input.qty, price)) throw new BitgetError("demo_margin", "可用保证金不足");
      const order: Order = { ...input, price, orderId: `O${++sequence}`, trxId: `T${sequence}` };
      const executable = input.side === "buy" ? units(price) >= units(s.ask1) : units(price) <= units(s.bid1);
      if (input.orderType === "limit" && !executable) pending.unshift(order);
      else {
        order.price = input.side === "buy" ? s.ask1 : s.bid1;
        archive({ ...order, status: "filled", cumExecQty: order.qty });
        held.unshift({ symbol: input.symbol, side: input.side, qty: input.qty, openPrice: order.price,
          positionId: `P${sequence}`, unrealizedPnl: "0", totalProfit: "0" });
      }
      return { trxId: order.trxId };
    },
    async cancel(orderId) {
      const index = pending.findIndex(order => order.orderId === orderId);
      if (index < 0) throw new BitgetError("demo_missing", "挂单已不存在");
      const [order] = pending.splice(index, 1);
      archive({ ...order, status: "cancelled", cumExecQty: "0" });
      return null;
    },
    async close(positionId, qty) {
      const index = held.findIndex(p => p.positionId === positionId), p = held[index];
      if (!p || units(qty) > units(p.qty)) throw new BitgetError("demo_position", "持仓手数已变化");
      const remaining = units(p.qty) - units(qty), side = p.side === "buy" ? "sell" : "buy";
      const s = sample(p.symbol);
      balance += profit(p, qty);
      archive({ symbol: p.symbol, side, qty, price: side === "sell" ? s.bid1 : s.ask1, orderType: "market",
        orderId: `O${++sequence}`, trxId: `T${sequence}`, status: "filled", cumExecQty: qty });
      if (remaining === 0n) held.splice(index, 1); else p.qty = decimal(remaining);
      return null;
    },
  };
}
