import { expect, open, test } from "nsh/test";
import { liveApi } from "../cfd/bitget";
import type { Candle } from "../cfd/model";
import { CfdSession } from "../cfd/session";
import { candleHistory, moveViewport, visibleRange } from "../ui/chartHistory";

function candle(time: number, price = "2"): Candle { return [String(time), "1", "3", "1", price]; }

test("merges overlapping history and refresh, coalesces loads, retries failures and stops at the end", async () => {
  const calls: (number | undefined)[] = [];
  let finish!: (rows: Candle[]) => void, fail!: (reason: Error) => void;
  const chart = candleHistory((_symbol, _iv, end) => {
    calls.push(end);
    return new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  });
  chart.select("XAUUSD", "15m");
  let read = chart.fetchPage();
  finish([candle(9), candle(6), candle(9)]); await read;
  read = chart.fetchPage(true); await chart.fetchPage(true);
  expect(calls).toEqual([undefined, 5]);
  fail(new Error("offline")); await read;
  expect(chart.pageError()).toBe("offline");
  read = chart.fetchPage(true); finish([candle(3), candle(6, "99")]); await read;
  read = chart.fetchPage(); finish([candle(9, "4"), candle(12)]); await read;
  expect(chart.rows()).toEqual([candle(3), candle(6), candle(9, "4"), candle(12)]);
  read = chart.fetchPage(true); finish([candle(3)]); await read;
  await chart.fetchPage(true);
  expect(chart.exhausted()).toBe(true);
  expect(calls).toEqual([undefined, 5, 5, undefined, 2]);
});

test("rejects delayed responses across symbol and timeframe switches including switching back", async () => {
  const pending: ((rows: Candle[]) => void)[] = [];
  const chart = candleHistory(() => new Promise(resolve => pending.push(resolve)));
  chart.select("A", "1m"); const a = chart.fetchPage();
  chart.select("B", "1m"); const b = chart.fetchPage();
  chart.select("A", "5m"); const c = chart.fetchPage();
  pending[2]([candle(3)]); pending[0]([candle(1)]); pending[1]([candle(2)]);
  await Promise.all([a, b, c]);
  expect(chart.rows()).toEqual([candle(3)]);
});

test("anchors zoom at the pointer and keeps panned bars fixed across prepend and refresh", () => {
  const rows = Array.from({ length: 100 }, (_, i) => candle(i + 100));
  const panned = moveViewport(rows, { first: null, count: 40 }, -20);
  expect(visibleRange(rows, panned)).toEqual({ start: 40, count: 40 });
  const zoomed = moveViewport(rows, panned, 0, 0.5, 0.75);
  expect(visibleRange(rows, zoomed)).toEqual({ start: 55, count: 20 });
  const merged = [candle(1), ...rows, candle(200)];
  expect(merged[visibleRange(merged, zoomed).start]).toEqual(rows[55]);
});

test("aggregates 5m and 30m using signed native intervals and the millisecond end cursor", async () => {
  const urls: string[] = [];
  const api = liveApi({ apiKey: "test", secret: "mock", passphrase: "only" }, async url => {
    urls.push(String(url));
    const step = String(url).includes("interval=15m") ? 900000 : 60000;
    const data = [[String(step), "3", "8", "2", "6"], ["0", "2", "4", "1", "3"]];
    return new Response(JSON.stringify({ code: "00000", data }));
  });
  const session = new CfdSession(api);
  for (const iv of ["5m", "30m"] as const) expect(await session.candles("XAUUSD", iv, "buy", 9999999)).toEqual([["0", "2", "8", "1", "6"]]);
  expect(urls[0]).toContain("endTime=9999999&interval=1m&limit=100&side=buy");
  expect(urls[1]).toContain("endTime=9999999&interval=15m&limit=100&side=buy");
});

test("shows the exchange position on the chart", async () => {
  const app = await open("./fixtures/ChartSession.tsx", { locale: "zh-CN", width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:chart-position-position-1");
  expect(app.texts().join(" ")).toContain("-3 USD");
});

test("panning to the left boundary fetches history and fullscreen preserves the selected range", async () => {
  const app = await open("./fixtures/ChartSession.tsx", { locale: "zh-CN", width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:kline-canvas");
  await app.press("id:symbol-item-XAGUSD");
  await app.waitFor("text:55/100根");
  const width = app.layout("id:kline-canvas")!.width;
  for (let i = 0; i < 3; i++) await app.drag("id:kline-canvas", { x: Math.floor(width * 0.32) });
  await app.waitFor("text:55/200根");
  await app.hover("id:chart-fullscreen"); // Read the visible right edge with the crosshair off the plot.
  const stamp = app.texts().find(t => /^\d\d-\d\d \d\d:\d\d$/.test(t));
  expect(Boolean(stamp)).toBe(true);
  await app.press("id:chart-fullscreen");
  await app.waitFor("text:退出全屏");
  await app.wait(750); // AppKit animates the transition to a separate full-screen space.
  await app.press("id:chart-fullscreen");
  await app.waitFor("id:topbar-refresh-btn");
  await app.wait(750);
  await app.hover("id:chart-fullscreen");
  expect(app.texts()).toContain(stamp);
  await app.press("id:topbar-refresh-btn");
  await app.waitFor("text:55/200根");
  expect(app.texts()).toContain(stamp);
});

test("opens chart fullscreen, searches and switches lists and confirms a chart sell", async () => {
  const app = await open("./fixtures/ChartSession.tsx", { locale: "zh-CN", width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:kline-canvas");
  await app.press("id:chart-fullscreen");
  await app.waitFor("text:退出全屏");
  await app.wait(750);
  await app.press("id:chart-symbol-picker");
  await app.waitFor("id:picker-cat-forex");
  await app.press("id:picker-cat-forex");
  await app.type("id:picker-search", "eur");
  expect(app.shows("id:picker-item-GBPUSD")).toBe(false);
  await app.press("id:picker-item-EURUSD");
  await app.press("id:interval-30m");
  await app.waitFor("id:kline-canvas");
  await app.press("id:chart-fullscreen");
  await app.waitFor("id:submit-order-btn");
  await app.wait(750);
  await app.press("id:chart-sell");
  await app.waitFor("id:order-confirm-dialog");
  expect(app.texts().join(" ")).toContain("卖出 / 做空");
  expect(app.texts().join(" ")).toContain("EURUSD");
  await app.press("id:confirm-order-submit");
  await app.waitFor("id:status-notice");
  expect(app.texts().join(" ")).toContain("已提交");
});
