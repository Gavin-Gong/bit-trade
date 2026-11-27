import { BitgetError, checkHistory, decimal, minutes, units, isStale, validateProtection } from "./model";
import type { Candle, CfdApi, ClosedTrade, HistoricalOrder, Instrument, Order, Position, Ticker } from "./model";

// Deterministic local prices and a single USD account with illustrative 1:100 margin.
export type MarketData = Pick<CfdApi, "instruments" | "tickers" | "candles">;
export function demoApi(market?: MarketData): CfdApi {
  const samples = [
    { symbol: "XAUUSD", bid1: "2620.50", ask1: "2620.60", contractSize: "100", digits: "2" },
    { symbol: "XAGUSD", bid1: "30.425", ask1: "30.445", contractSize: "5000", digits: "3" },
    { symbol: "NAS100", bid1: "20842.50", ask1: "20844.00", contractSize: "1", digits: "2" },
    { symbol: "US500", bid1: "5998.25", ask1: "5998.75", contractSize: "1", digits: "2" },
    { symbol: "EURUSD", bid1: "1.08512", ask1: "1.08524", contractSize: "100000", digits: "5" },
    { symbol: "GBPUSD", bid1: "1.26740", ask1: "1.26755", contractSize: "100000", digits: "5" },
    { symbol: "USDJPY", bid1: "153.420", ask1: "153.435", contractSize: "100000", digits: "3" },
    { symbol: "USOIL", bid1: "76.54", ask1: "76.57", contractSize: "1000", digits: "2" },
    { symbol: "UKOIL", bid1: "79.82", ask1: "79.86", contractSize: "1000", digits: "2" },
    { symbol: "Wheat", bid1: "550.00", ask1: "550.25", contractSize: "5000", digits: "2" },
  ];
  const instruments: Instrument[] = samples.map(s => ({ ...s, symbolCategory: s.symbol,
    enable: "2", minVolume: "0.01", stepVolume: "0.01", maxVolume: "100", stopLevel: "10",
    tickSize: s.digits === "5" ? "0.00001" : s.digits === "3" ? "0.001" : "0.01" }));
  const rules = new Map<string, Instrument>();
  const quotes = new Map<string, Ticker>();
  const scale = units("1"), pending: Order[] = [], held: Position[] = [];
  const history: { time: number; entry: HistoricalOrder }[] = [];
  const closed: ClosedTrade[] = [];
  let sequence = 1000, balance = units("10000");
  function sample(symbol: string) {
    const quote = quotes.get(symbol), rule = rules.get(symbol);
    if (market) {
      if (!quote || !rule) throw new Error("缺少品种规则或报价");
      return { ...rule, bid1: quote.bid1, ask1: quote.ask1 };
    }
    const sample = samples.find(s => s.symbol === symbol);
    if (!sample) throw new Error("模拟账户没有该品种");
    return sample;
  }
  function profit(position: Position, qty: string) {
    const s = sample(position.symbol);
    const difference = position.side === "buy" ? units(s.bid1) - units(position.openPrice) : units(position.openPrice) - units(s.ask1);
    return difference * units(qty) * units(s.contractSize) / (scale * scale);
  }
  function margin(symbol: string, qty: string, price: string) {
    return units(qty) * units(price) * units(sample(symbol).contractSize) / (100n * scale * scale);
  }
  function account() {
    const used = held.reduce((v, p) => v + margin(p.symbol, p.qty, p.openPrice), 0n);
    const reserved = pending.reduce((v, p) => v + margin(p.symbol, p.qty, p.price), 0n);
    const pnl = held.reduce((v, p) => v + profit(p, p.qty), 0n), equity = balance + pnl;
    return { balance: decimal(balance), equity: decimal(equity), currency: "USD", pnl: decimal(pnl), marginUsed: decimal(used), marginFree: decimal(equity - used - reserved) };
  }
  function archive(entry: HistoricalOrder) { history.unshift({ time: Date.now(), entry }); }
  function settle(position: Position, qty: string) {
    const remaining = units(position.qty) - units(qty), side = position.side === "buy" ? "sell" : "buy";
    const s = sample(position.symbol);
    const net = profit(position, qty);
    balance += net;
    archive({ symbol: position.symbol, side, qty, price: side === "sell" ? s.bid1 : s.ask1, orderType: "market",
      orderId: `O${++sequence}`, trxId: `T${sequence}`, status: "filled", cumExecQty: qty });
    closed.unshift({ id: String(sequence), orderId: `O${sequence}`, symbol: position.symbol, qty, openPrice: position.openPrice,
      closePrice: side === "sell" ? s.bid1 : s.ask1, time: Date.now(), netPnl: decimal(net) });
    if (remaining === 0n) held.splice(held.indexOf(position), 1); else position.qty = decimal(remaining);
  }
  return {
    async instruments() {
      if (!market) return instruments.map(s => ({ ...s }));
      const list = await market.instruments();
      for (const rule of list) rules.set(rule.symbol, rule);
      return list;
    },
    async tickers(symbol) {
      if (market) {
        const list = await market.tickers(symbol);
        for (const quote of list) {
          if (Number(quotes.get(quote.symbol)?.quoteTime) > Number(quote.quoteTime)) continue;
          quotes.set(quote.symbol, quote);
          if (isStale(quote)) continue;
          for (const p of held.filter(p => p.symbol === quote.symbol)) {
            const long = p.side === "buy", px = units(long ? quote.bid1 : quote.ask1);
            if ((p.takeProfit && (long ? px >= units(p.takeProfit) : px <= units(p.takeProfit))) ||
                (p.stopLoss && (long ? px <= units(p.stopLoss) : px >= units(p.stopLoss)))) settle(p, p.qty);
          }
        }
        return list;
      }
      return samples.filter(s => !symbol || s.symbol === symbol).map((s): Ticker => ({ ...s, quoteTime: String(Date.now()),
        bidOpenPriceChange: "0.0012", askOpenPriceChange: "0.0012", highPrice: (Number(s.bid1) * 1.004).toFixed(Number(s.digits)), lowPrice: (Number(s.bid1) * 0.996).toFixed(Number(s.digits)) }));
    },
    async candles(symbol, interval, side, endTime) {
      if (market) return market.candles(symbol, interval, side, endTime);
      const s = sample(symbol), step = minutes[interval] * 60_000;
      const now = Date.now(), end = Math.floor((endTime ?? now) / step) * step, base = Number(side === "buy" ? s.ask1 : s.bid1);
      const shape = (i: number) => base * (1 + 0.001 * Math.sin(i * 0.45) + 0.0006 * Math.cos(i * 1.3));
      const format = (n: number) => n.toFixed(Number(s.digits));
      const length = Math.max(0, Math.min(100, 1 + Math.floor((end - (now - 90 * 86400000)) / step)));
      return Array.from({ length }, (_, i): Candle => {
        const time = end - (length - 1 - i) * step, index = time / step;
        const open = shape(index), close = time === Math.floor(now / step) * step ? base : shape(index + 1);
        return [String(time), format(open), format(Math.max(open, close) + base * 0.0003), format(Math.min(open, close) - base * 0.0002), format(close)];
      });
    },
    fills: async symbol => history.filter(h => h.entry.symbol === symbol && h.entry.status === "filled")
      .map(({ time, entry }) => ({ id: entry.orderId, symbol, side: entry.side, time, price: entry.price })),
    async protect(draft) {
      const position = held.find(p => p.positionId === draft.position.positionId);
      if (!position) throw new Error("持仓已不存在");
      const data = sample(position.symbol);
      const rule = market ? rules.get(position.symbol) : instruments.find(i => i.symbol === position.symbol);
      const quote = market ? quotes.get(position.symbol) : { ...data, quoteTime: String(Date.now()), highPrice: data.ask1, lowPrice: data.bid1, askOpenPriceChange: "0", bidOpenPriceChange: "0" };
      validateProtection(draft, position, rule, quote);
      position[draft.kind] = draft.price;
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
    async closedTrades(startTime, endTime, cursor) {
      const rows = closed.filter(t => t.time >= startTime && t.time <= endTime);
      const offset = cursor ? rows.findIndex(t => t.id === cursor) + 1 : 0;
      const trades = rows.slice(offset, offset + 50);
      return { trades, nextCursor: rows.length > offset + 50 ? trades[49].id : undefined };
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
          takeProfit: input.takeProfit, stopLoss: input.stopLoss, positionId: `P${sequence}`, unrealizedPnl: "0", totalProfit: "0" });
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
      if (market) {
        const fresh = (await market.tickers(p.symbol)).find(q => q.symbol === p.symbol);
        if (!fresh || isStale(fresh)) throw new BitgetError("demo_quote", "缺少有效平仓报价，请刷新行情");
        quotes.set(p.symbol, fresh);
      }
      if (!held.includes(p) || units(qty) > units(p.qty)) throw new BitgetError("demo_position", "持仓手数已变化");
      settle(p, qty);
      return null;
    },
  };
}
