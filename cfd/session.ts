import { BitgetError, decimal, minutes, units, validateClose, validateOrder, validateProtection } from "./model";
import type { Candle, CfdApi, HistoricalOrder, HistoryQuery, Interval, PlaceOrder, Protection, Side } from "./model";

export interface TradeResult {
  status: "unconfirmed" | "submitted" | "open" | "filled" | "partially_filled" | "cancelled" | "closed" | "reduced";
  symbol: string; trxId?: string; orderId?: string; positionId?: string; remainingQty?: string;
}

export class CfdSession {
  constructor(private readonly api: CfdApi, private readonly gate = { busy: false }, private readonly exchangeValidatesRules = false) {}
  instruments() { return this.api.instruments(); }
  tickers(symbol?: string) { return this.api.tickers(symbol); }
  async candles(symbol: string, interval: Interval, side: Side, endTime?: number) {
    if (interval !== "5m" && interval !== "30m") return this.api.candles(symbol, interval, side, endTime);
    const native = interval === "5m" ? "1m" : "15m";
    const rows = await this.api.candles(symbol, native, side, endTime);
    const sorted = [...new Map(rows.map(row => [Number(row[0]), row])).values()].sort((a, b) => Number(a[0]) - Number(b[0]));
    const width = minutes[interval] * 60000;
    const groups: Candle[] = [];
    for (const row of sorted) {
      const time = Math.floor(Number(row[0]) / width) * width;
      // An arbitrary page boundary can cut through the oldest bucket. The next request refetches it.
      if (rows.length >= 100 && time < Number(sorted[0][0])) continue;
      const last = groups[groups.length - 1];
      if (last?.[0] !== String(time)) groups.push([String(time), row[1], row[2], row[3], row[4]]);
      else {
        if (Number(row[2]) > Number(last[2])) last[2] = row[2];
        if (Number(row[3]) < Number(last[3])) last[3] = row[3];
        last[4] = row[4];
      }
    }
    return groups;
  }
  get canProtect() { return !!this.api.protect; }
  get canReadFills() { return !!this.api.fills; }
  fills(symbol: string) { return this.api.fills?.(symbol) ?? Promise.resolve([]); }
  protect(draft: Protection) {
    return this.exclusive(async () => {
      if (!this.api.protect) throw new Error("Bitget CFD 暂未开放持仓保护修改接口");
      const { position } = draft;
      const [rule, quotes, positions] = await Promise.all([this.instrument(position.symbol), this.tickers(position.symbol), this.positions()]);
      validateProtection(draft, positions.find(p => p.positionId === position.positionId), rule, quotes.find(q => q.symbol === position.symbol));
      await this.api.protect(draft);
    });
  }
  funds() { return this.api.funds(); }
  orders(symbol: string) { return this.api.orders(symbol); }
  history(symbol: string, query?: HistoryQuery) { return this.api.history(symbol, query); }
  closedTrades(startTime: number, endTime: number, cursor?: string) { return this.api.closedTrades(startTime, endTime, cursor); }
  positions() { return this.api.positions(); }

  private async exclusive<T>(action: () => Promise<T>) {
    if (this.gate.busy) throw new Error("正在处理上一笔操作");
    this.gate.busy = true;
    try { return await action(); } finally { this.gate.busy = false; }
  }
  private async instrument(symbol: string) {
    try {
      const rule = (await this.instruments()).find(item => item.symbol === symbol);
      if (!rule) throw new Error("账户品种不存在");
      return rule;
    } catch (error) {
      // Bitget can deny account specifications while still accepting CFD orders.
      if (this.exchangeValidatesRules && error instanceof BitgetError && error.code === "40014") return undefined;
      throw error;
    }
  }
  place(input: PlaceOrder) {
    const order = { ...input };
    return this.exclusive(async () => {
      const [rule, quotes] = await Promise.all([this.instrument(order.symbol), this.tickers(order.symbol)]);
      const quote = quotes.find(item => item.symbol === order.symbol);
      if (!quote) throw new Error("暂无该品种报价");
      validateOrder(order, rule, quote);
      let trxId: string;
      try {
        ({ trxId } = await this.api.place(order));
      } catch (error) {
        if (error instanceof BitgetError && !error.uncertain) throw error;
        return { status: "unconfirmed", symbol: order.symbol } satisfies TradeResult;
      }
      const result: TradeResult = { status: "submitted", symbol: order.symbol, trxId };
      return trxId ? await this.orderResult(result) ?? result : result;
    });
  }
  cancel(symbol: string, orderId: string) {
    return this.exclusive(async () => {
      if (!symbol || !orderId) throw new Error("缺少待撤订单");
      const result: TradeResult = { status: "submitted", symbol, orderId };
      if (!(await this.orders(symbol)).some(o => o.symbol === symbol && o.orderId === orderId)) {
        const actual = await this.orderResult(result);
        if (actual) return actual;
        throw new Error("当前品种找不到待撤订单，请刷新");
      }
      try {
        await this.api.cancel(orderId);
      } catch (error) {
        const actual = await this.orderResult(result);
        if (actual) return actual;
        if (error instanceof BitgetError && !error.uncertain) throw error;
        return { ...result, status: "unconfirmed" } satisfies TradeResult;
      }
      return await this.orderResult(result) ?? result;
    });
  }
  close(positionId: string, qty: string) {
    return this.exclusive(async () => {
      const position = (await this.positions()).find(item => item.positionId === positionId);
      if (!position) throw new Error("持仓已不存在，请刷新");
      validateClose(position, qty, await this.instrument(position.symbol));
      const result: TradeResult = { status: "submitted", symbol: position.symbol, positionId };
      try {
        await this.api.close(positionId, qty);
      } catch (error) {
        if (error instanceof BitgetError && !error.uncertain) throw error;
        result.status = "unconfirmed";
      }
      const expected = units(position.qty) - units(qty);
      try {
        const held = (await this.positions()).find(item => item.positionId === positionId);
        if (!held && expected === 0n) return { ...result, status: "closed", remainingQty: "0" } satisfies TradeResult;
        if (held && units(held.qty) === expected) return { ...result, status: "reduced", remainingQty: decimal(expected) } satisfies TradeResult;
      } catch { /* Keep the submission result when positions cannot be refreshed. */ }
      return result;
    });
  }
  private async orderResult(result: TradeResult): Promise<TradeResult | undefined> {
    const { symbol, trxId, orderId } = result;
    const matches = (row: { symbol: string; trxId?: string; orderId: string }) => row.symbol === symbol && (trxId ? row.trxId === trxId : row.orderId === orderId);
    const open = trxId ? (await this.orders(symbol).catch(() => [])).find(matches) : undefined;
    const endTime = Date.now(), startTime = endTime - 30 * 86_400_000;
    const seen = new Set<string>();
    let cursor: string | undefined;
    for (let pageNo = 1; ; pageNo++) {
      const page: HistoricalOrder[] = await this.history(symbol, { pageNo, cursor, startTime, endTime, limit: 50 }).catch(() => []);
      const entry = page.find(matches);
      if (entry) {
        if (entry.status === "partially_filled" && !trxId) break;
        return { ...result, status: entry.status, orderId: entry.orderId, trxId: entry.trxId ?? trxId };
      }
      if (open || page.length < 50) break;
      cursor = page[page.length - 1].orderId;
      if (seen.has(cursor)) break;
      seen.add(cursor);
    }
    if (open) return { ...result, status: "open", orderId: open.orderId };
  }
}
