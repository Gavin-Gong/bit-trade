import { expect, open, test } from "nsh/test";
import { createDemoSession } from "./cfd";
import { liveApi, signature } from "./cfd/bitget";
import { demoApi } from "./cfd/demo";
import { BitgetError, checkHistory, validateOrder } from "./cfd/model";
import type { PlaceOrder, HistoricalOrder } from "./cfd/model";
import { CfdSession } from "./cfd/session";
import { createHash } from "crypto";

const symbol = "XAUUSD";
const buy: PlaceOrder = { symbol, side: "buy", orderType: "market", qty: "0.30" };
const credentials = { apiKey: "fixture-key", secret: "fixture-secret", passphrase: "fixture-pass" };
function fixture() {
  const api = demoApi();
  return { api, session: new CfdSession(api) };
}

test("signs the exact GET query and POST body using independent fixed vectors", () => {
  expect(signature(credentials.secret, "1700000000000", "GET", "/api/v3/cfd/market/tickers?symbol=XAUUSD.pro")).toBe("aTK8CZMhasGLoo1l7c6G8dym/KfTeF9M38ZyFnet15g=");
  expect(signature(credentials.secret, "1700000000000", "POST", "/api/v3/cfd/trade/place-order", '{"symbol":"XAUUSD.s","orderType":"market","side":"buy","qty":"0.10"}')).toBe("lMHt3UHCQP0UgelZJgiv99tOjH7K11MPLfzd9A6uFP0=");
});

test("requires both write access and UTA trading scope and signs the account info GET", async () => {
  for (const [permType, permissions, market, trade] of [
    ["readonly", ["uta_trade"], true, false], ["read_and_write", ["uta_trade"], true, true],
    ["read-and-write", ["uta_mgt", "withdraw"], false, false], ["read-only", [], false, false],
  ] as const) {
    const api = liveApi(credentials, async (url, init) => {
      const path = "/api/v3/account/info";
      expect(String(url)).toBe("https://api.bitget.com" + path);
      expect(init!.method).toBe("GET");
      const headers = init!.headers as Record<string, string>;
      expect(headers["ACCESS-SIGN"]).toBe(signature(credentials.secret, headers["ACCESS-TIMESTAMP"], "GET", path));
      return new Response(JSON.stringify({ code: "00000", data: { permType, permissions } }));
    });
    expect(await api.access()).toEqual({ market, trade });
  }
  const malformed = liveApi(credentials, async () => new Response(JSON.stringify({
    code: "00000", data: { permType: "read-and-write", permissions: "uta_trade" },
  })));
  await expect(malformed.access()).rejects.toThrow("无法识别");
});

test("reads CFD history when Bitget returns an order ID without a request ID", async () => {
  const entry = { orderId: "fixture-order", symbol, side: "buy", orderType: "market", price: "100", qty: "1", cumExecQty: "1", status: "filled" };
  const api = liveApi(credentials, async () => new Response(JSON.stringify({ code: "00000", data: { list: [entry] } })));
  expect(await api.history(symbol)).toEqual([entry]);
});

test("keeps full ledger IDs and advances past non-trade records", async () => {
  const ledger = { symbol, qty: 1, openPrice: 2620, closePrice: 2619, balanceChange: -1.5, ts: Date.now() };
  const row = JSON.stringify(ledger).slice(0, -1) + ',"id":12345678901234567891,"orderId":12345678901234567893}';
  const empty = '{"id":12345678901234567899,"qty":0,"symbol":""}';
  const api = liveApi(credentials, async url => {
    const more = String(url).includes("cursor=12345678901234567899");
    const page = more ? [] : [row, ...Array(49).fill(empty)];
    return new Response('{"code":"00000","data":[' + page.join(",") + ']}');
  });
  const end = Date.now();
  const page = await api.closedTrades(end - 1000, end);
  expect(page.trades.length).toBe(1);
  expect(page.trades[0].orderId).toBe("12345678901234567893");
  expect(page.nextCursor).toBe("12345678901234567899");
  expect((await api.closedTrades(end - 1000, end, page.nextCursor)).trades).toEqual([]);
});

test("follows the live ledger cursor independently of page size and ignores a repeated cursor", async () => {
  const entry = { id: "42", orderId: "84", symbol, qty: 1, openPrice: 100, closePrice: 98, ts: 1000, balanceChange: -2.25 };
  const cursor = "next/42";
  const api = liveApi(credentials, async url => {
    const more = String(url).includes("cursor=next%2F42");
    const list = more ? [{ id: "41", qty: 0 }] : [entry];
    return new Response(JSON.stringify({ code: "00000", data: { list, cursor } }));
  });
  const first = await api.closedTrades(0, 2000);
  expect(first.trades[0].netPnl).toBe("-2.25");
  expect(first.nextCursor).toBe(cursor);
  const second = await api.closedTrades(0, 2000, first.nextCursor);
  expect(second.trades).toEqual([]);
  expect(second.nextCursor).toBeUndefined();
});

test("preserves suffixes, sends documented keys, sorts candles and coalesces fund reads", async () => {
  const paths: string[] = [], bodies: unknown[] = [];
  const api = liveApi(credentials, async (url, init) => {
    const path = String(url).replace("https://api.bitget.com", "");
    paths.push(path);
    const headers = init!.headers as Record<string, string>;
    expect(headers["ACCESS-SIGN"]).toBe(signature(credentials.secret, headers["ACCESS-TIMESTAMP"], init!.method!, path, String(init!.body ?? "")));
    if (init!.body) bodies.push(JSON.parse(String(init!.body)));
    let data: unknown = null;
    if (path.includes("history-candlestick")) data = [["200", "2", "3", "1", "2"], ["100", "2", "3", "1", "2"]];
    if (path.includes("fund-detail")) data = await demoApi().funds();
    if (path.includes("place-order")) data = { trxId: "12345678901234567890" };
    if (path.includes("history-order")) data = { list: [] };
    return new Response(JSON.stringify({ code: "00000", data }));
  });
  expect((await api.candles("XAUUSD.pro", "1h", "sell"))[0][0]).toBe("100");
  expect(paths[0]).toContain("interval=1h&limit=100&side=sell&symbol=XAUUSD.pro");
  await Promise.all([api.funds(), api.funds()]);
  expect(paths.filter(p => p.includes("fund-detail")).length).toBe(1);
  expect((await api.place(buy)).trxId).toBe("12345678901234567890");
  await api.cancel("019");
  await api.close("091", "0.10");
  await api.history(symbol, { cursor: "019", pageNo: 2 });
  expect(bodies).toEqual([buy, {orderId: "019"}, {positionId: "091", qty: "0.10"}]);
  expect(paths[paths.length - 1]).toContain("cursor=019");
});

test("limit order is visible, reserves margin and cancels by exchange order ID", async () => {
  const session = createDemoSession();
  const initial = await session.funds();
  const result = await session.place({ ...buy, orderType: "limit", price: "2600.00" });
  expect(result.status).toBe("open");
  expect((await session.orders(symbol))[0].trxId).toBe(result.trxId);
  expect((await session.funds()).marginFree).toBe("9220");
  expect((await session.cancel(symbol, result.orderId!)).status).toBe("cancelled");
  expect(await session.orders(symbol)).toEqual([]);
  expect((await session.history(symbol))[0].status).toBe("cancelled");
  expect(await session.funds()).toEqual(initial);
});

test("market fill, partial close and final close update the selected position and USD account", async () => {
  const { session } = fixture();
  expect((await session.place(buy)).status).toBe("filled");
  const id = (await session.positions())[0].positionId;
  expect((await session.funds()).pnl).toBe("-3");
  expect((await session.close(id, "0.10")).remainingQty).toBe("0.2");
  expect((await session.positions())[0].qty).toBe("0.2");
  await expect(session.close(id, "0.21")).rejects.toThrow("超过持仓");
  expect((await session.close(id, "0.20")).status).toBe("closed");
  expect(await session.positions()).toEqual([]);
  expect((await session.funds()).balance).toBe("9997");
  expect((await session.history(symbol)).length).toBe(3);
  const { trades } = await session.closedTrades(0, Date.now());
  expect(trades.map(t => [t.orderId, t.netPnl])).toEqual([["O1003", "-2"], ["O1002", "-1"]]);
});

test("only a denied live specification read delegates contract rules to the exchange", async () => {
  const { api } = fixture();
  const venue = { ...api, instruments: async () => { throw new BitgetError("40014", "规格读取受限"); } };
  const live = new CfdSession(venue, { busy: false }, true);
  await expect(new CfdSession(venue).place(buy)).rejects.toThrow("规格读取受限");
  await expect(live.place({ ...buy, qty: "0" })).rejects.toThrow("大于零");
  await expect(live.place({ ...buy, orderType: "limit", price: "0" })).rejects.toThrow("价格必须大于零");
  await expect(live.place({ ...buy, stopLoss: "3000" })).rejects.toThrow("止盈止损方向");
  expect((await live.place(buy)).status).toBe("filled");
  const [holding] = await live.positions();
  await expect(live.close(holding.positionId, "0.31")).rejects.toThrow("超过持仓");
  expect((await live.close(holding.positionId, "0.10")).status).toBe("reduced");
  venue.instruments = async () => { throw new Error("读取超时"); };
  await expect(live.place(buy)).rejects.toThrow("读取超时");
});

test("enforces instrument rules using exact decimals and rejects stale quotes", async () => {
  const api = demoApi(), [rule] = await api.instruments(), [ticker] = await api.tickers(symbol);
  const valid = { ...buy, takeProfit: "2621.00", stopLoss: "2620.40" };
  validateOrder(valid, rule, ticker);
  expect(() => validateOrder({ ...valid, qty: "0.3000000000000000001" }, rule, ticker)).toThrow("步长");
  expect(() => validateOrder({ ...valid, qty: "100.01" }, rule, ticker)).toThrow("范围");
  expect(() => validateOrder({ ...valid, stopLoss: "2620.41" }, rule, ticker)).toThrow("最小距离");
  expect(() => validateOrder({ ...valid, takeProfit: "2621.001" }, rule, ticker)).toThrow("最小变动");
  expect(() => validateOrder(valid, { ...rule, enable: "1" }, ticker)).toThrow("只允许平仓");
  expect(() => validateOrder(valid, rule, { ...ticker, quoteTime: "100" })).toThrow("过期");
  expect(() => checkHistory({ startTime: 0 }, Date.now())).toThrow("90 天");
  expect(() => checkHistory({ pageNo: 2 }, Date.now())).toThrow("分页");
});

test("a lost response permits a new submission after the in-flight request ends", async () => {
  const { session, api } = fixture();
  const place = api.place;
  let writes = 0;
  api.place = async order => { writes++; await place(order); throw new Error("timeout"); };
  const first = session.place(buy);
  await expect(session.place(buy)).rejects.toThrow("正在处理");
  expect((await first).status).toBe("unconfirmed");
  expect(writes).toBe(1);
  api.place = place;
  expect((await session.place(buy)).status).toBe("filled");
  expect((await session.history(symbol)).length).toBe(2);
});

test("reports submission on a read outage and recognizes a subsequent partial execution", async () => {
  const { session, api } = fixture();
  const history = api.history;
  api.history = async () => { throw new Error("offline"); };
  expect(await session.place(buy)).toEqual({ status: "submitted", symbol, trxId: "T1001" });
  api.history = async s => (await history(s)).map((o): HistoricalOrder => ({ ...o, status: "partially_filled", cumExecQty: "0.10" }));
  expect((await session.place(buy)).status).toBe("partially_filled");
});

test("reports the actual fill when cancellation loses the race", async () => {
  const { api, session } = fixture();
  const placed = await session.place({ ...buy, orderType: "limit", price: "2600" });
  const [order] = await session.orders(symbol);
  await expect(session.cancel("EURUSD.s", placed.orderId!)).rejects.toThrow("当前品种");
  api.cancel = async () => {
    api.orders = async () => [];
    api.history = async () => [{ ...order, status: "filled", cumExecQty: order.qty }];
    throw new BitgetError("order_gone", "挂单已不存在", true);
  };
  expect((await session.cancel(symbol, placed.orderId!)).status).toBe("filled");
});

test("distinguishes rejected requests from unconfirmed writes", async () => {
  for (const code of ["40008", "40009", "25620", "429", "25001"]) {
    const { api, session } = fixture();
    const remote = liveApi(credentials, async () => new Response(JSON.stringify({ code }), { status: code === "429" ? 429 : 200 }));
    api.place = remote.place;
    if (code === "25001") {
      expect((await session.place(buy)).status).toBe("unconfirmed");
    } else {
      await expect(session.place(buy)).rejects.toMatchObject({ code });
    }
  }
});

test("a legacy review record cannot block a new submission after restart", async () => {
  const base = "https://api.bitget.com/api/v3/cfd/";
  const demo = demoApi();
  const network = {
    [base + "account/instruments"]: { body: { code: "00000", data: await demo.instruments() } },
    [base + "market/tickers?symbol=XAUUSD"]: { body: { code: "00000", data: await demo.tickers(symbol) } },
    ["POST " + base + "trade/place-order"]: { error: "connection lost" },
  };
  const entry = "./tests/fixtures/LiveSession.tsx";
  const app = await open(entry, { network });
  await app.press("Submit fixture");
  await app.waitFor("unconfirmed");
  expect(app.requests().filter(r => r.method === "POST").length).toBe(1);
  expect(Object.keys(app.storage())).toHaveLength(0);
  const key = "cfd.pending." + createHash("sha256").update(credentials.apiKey).digest("hex");
  const storage = { [key]: JSON.stringify({ kind: "place", symbol, order: buy, startedAt: 0 }) };
  const reopened = await open(entry, { storage, network });
  await reopened.press("Submit fixture");
  await reopened.waitFor("unconfirmed");
  expect(reopened.requests().filter(r => r.method === "POST")).toHaveLength(1);
});

test("an unconfirmed cancellation leaves the open order available to cancel again", async () => {
  const { session, api } = fixture();
  const placed = await session.place({ ...buy, orderType: "limit", price: "2600" });
  const cancel = api.cancel;
  api.cancel = async () => { throw new Error("connection lost"); };
  expect((await session.cancel(symbol, placed.orderId!)).status).toBe("unconfirmed");
  api.cancel = cancel;
  expect((await session.cancel(symbol, placed.orderId!)).status).toBe("cancelled");
});

test("an unconfirmed close allows another close at the current held quantity", async () => {
  const { session, api } = fixture();
  await session.place(buy);
  const position = (await session.positions())[0];
  const close = api.close;
  api.close = async () => { throw new BitgetError("25001", "timeout", true); };
  expect((await session.close(position.positionId, "0.10")).status).toBe("unconfirmed");
  api.close = close;
  expect((await session.close(position.positionId, "0.10")).remainingQty).toBe("0.2");
});
