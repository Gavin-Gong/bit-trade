import { BitgetError, decimal, units, validateClose, validateOrder } from "./model";
import type { CfdApi, HistoricalOrder, HistoryQuery, Interval, PlaceOrder, Side } from "./model";

export type PendingTrade = {
  kind: "place" | "cancel" | "close"; symbol: string; startedAt: number;
  order?: PlaceOrder; trxId?: string; orderId?: string; positionId?: string; qty?: string; priorQty?: string;
};
export interface TradeResult {
  status: "pending_review" | "open" | "filled" | "partially_filled" | "cancelled" | "closed" | "reduced";
  symbol: string; trxId?: string; orderId?: string; positionId?: string; remainingQty?: string;
}
export interface TradeJournal { read(): Promise<PendingTrade | null>; write(value: PendingTrade | null): Promise<void> }

export class CfdSession {
  constructor(private readonly api: CfdApi, private readonly journal: TradeJournal, private readonly gate = { busy: false }, private readonly exchangeValidatesRules = false) {}
  instruments() { return this.api.instruments(); }
  tickers(symbol?: string) { return this.api.tickers(symbol); }
  candles(symbol: string, interval: Interval, side: Side) { return this.api.candles(symbol, interval, side); }
  funds() { return this.api.funds(); }
  orders(symbol: string) { return this.api.orders(symbol); }
  history(symbol: string, query?: HistoryQuery) { return this.api.history(symbol, query); }
  positions() { return this.api.positions(); }
  pending() { return this.journal.read(); }

  private async exclusive<T>(action: () => Promise<T>) {
    if (this.gate.busy) throw new Error("正在处理上一笔操作");
    this.gate.busy = true;
    try { return await action(); } finally { this.gate.busy = false; }
  }
  private async checkPending() {
    if (await this.pending()) throw new Error("请先核对上一笔交易");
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
      await this.checkPending();
      const [rule, quotes] = await Promise.all([this.instrument(order.symbol), this.tickers(order.symbol)]);
      const quote = quotes.find(item => item.symbol === order.symbol);
      if (!quote) throw new Error("暂无该品种报价");
      validateOrder(order, rule, quote);
      const pending: PendingTrade = { kind: "place", symbol: order.symbol, order, startedAt: Date.now() };
      return this.submit(pending, async () => {
        const result = await this.api.place(order);
        if (!result.trxId) throw new Error("缺少请求号");
        pending.trxId = result.trxId;
        await this.journal.write(pending);
      });
    });
  }
  cancel(symbol: string, orderId: string) {
    return this.exclusive(async () => {
      await this.checkPending();
      if (!symbol || !orderId) throw new Error("缺少待撤订单");
      const pending: PendingTrade = { kind: "cancel", symbol, orderId, startedAt: Date.now() };
      if (!(await this.orders(symbol)).some(o => o.symbol === symbol && o.orderId === orderId)) {
        const actual = await this.observed(pending);
        if (actual.status === "pending_review") throw new Error("当前品种找不到待撤订单，请刷新");
        return actual;
      }
      return this.submit(pending, () => this.api.cancel(orderId));
    });
  }
  close(positionId: string, qty: string) {
    return this.exclusive(async () => {
      await this.checkPending();
      const position = (await this.positions()).find(item => item.positionId === positionId);
      if (!position) throw new Error("持仓已不存在，请刷新");
      validateClose(position, qty, await this.instrument(position.symbol));
      return this.submit({ kind: "close", symbol: position.symbol, positionId, qty, priorQty: position.qty,
        startedAt: Date.now() }, () => this.api.close(positionId, qty));
    });
  }
  private async submit(pending: PendingTrade, send: () => Promise<unknown>) {
    // Persist intent before the request can reach the exchange, including across a crash.
    await this.journal.write(pending);
    try { await send(); } catch (error) {
      if (error instanceof BitgetError && !error.uncertain) {
        if (pending.kind === "cancel") {
          const actual = await this.resolve(pending);
          if (actual.status !== "pending_review") return actual;
        }
        await this.journal.write(null);
        throw error;
      }
      return pending.kind === "place" ? this.review(pending) : this.resolve(pending);
    }
    return this.resolve(pending);
  }
  private review(p: PendingTrade): TradeResult {
    return { status: "pending_review", symbol: p.symbol, trxId: p.trxId, orderId: p.orderId, positionId: p.positionId };
  }
  private async observed(p: PendingTrade): Promise<TradeResult> {
    const result = this.review(p);
    if (p.kind === "close") {
      const held = (await this.positions()).find(item => item.positionId === p.positionId);
      const expected = units(p.priorQty!) - units(p.qty!);
      if (!held && expected === 0n) return { ...result, status: "closed", remainingQty: "0" };
      if (held && units(held.qty) === expected) return { ...result, status: "reduced", remainingQty: decimal(expected) };
      return result;
    }
    if (!p.trxId && !p.orderId) return result;
    const matches = (row: { symbol: string; trxId?: string; orderId: string }) => row.symbol === p.symbol && (p.trxId ? row.trxId === p.trxId : row.orderId === p.orderId);
    const open = (await this.orders(p.symbol)).find(matches);
    // History distinguishes partial fills even when a remainder is still open.
    const endTime = Date.now(), startTime = endTime - 30 * 86_400_000;
    const seen = new Set<string>();
    let cursor: string | undefined;
    for (let pageNo = 1; ; pageNo++) {
      const page: HistoricalOrder[] = await this.history(p.symbol, { pageNo, cursor, startTime, endTime, limit: 50 });
      const entry = page.find(matches);
      if (entry && ["filled", "partially_filled", "cancelled"].includes(entry.status)) {
        if (p.kind !== "cancel" || entry.status !== "partially_filled") return { ...result, status: entry.status, orderId: entry.orderId, trxId: entry.trxId };
        return result;
      }
      if (open || page.length < 50) break;
      cursor = page[page.length - 1].orderId;
      if (seen.has(cursor)) break;
      seen.add(cursor);
    }
    if (p.kind === "place" && open) return { ...result, status: "open", orderId: open.orderId };
    return result;
  }
  private async resolve(p: PendingTrade) {
    let result: TradeResult;
    try { result = await this.observed(p); } catch { return this.review(p); }
    if (result.status !== "pending_review") await this.journal.write(null);
    return result;
  }
  reconcile() {
    return this.exclusive(async () => {
      const p = await this.pending();
      return p ? this.resolve(p) : null;
    });
  }
  acknowledgeReview() { return this.exclusive(() => this.journal.write(null)); }
}
