import { expect, open, test } from "nsh/test";
import { setLocale } from "nsh/i18n";
import { liveApi } from "../cfd/bitget";
import type { Candle } from "../cfd/model";
import { CfdSession } from "../cfd/session";
import { candleHistory, moveViewport, viewportWindow, visibleRange } from "../ui/chartHistory";
import { enterCredentials, liveNetwork } from "./connect";
import { holding, venueFixture } from "./fixtures/venue";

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

test("anchors zoom at the pointer, preserves fractional pan across prepend, and allows right-side blank space", () => {
  const rows = Array.from({ length: 100 }, (_, i) => candle(i + 100));
  const panned = moveViewport(rows, { first: null, count: 40 }, -20);
  expect(visibleRange(rows, panned)).toEqual({ start: 40, count: 40 });
  const zoomed = moveViewport(rows, panned, 0, 0.5, 0.75);
  expect(visibleRange(rows, zoomed)).toEqual({ start: 55, count: 20 });
  const merged = [candle(1), ...rows, candle(200)];
  expect(merged[visibleRange(merged, zoomed).start]).toEqual(rows[55]);

  // Dragging left leaves blank space on the right.
  const blank = moveViewport(rows, { first: null, count: 40 }, 15);
  const blankWin = viewportWindow(rows, blank);
  expect(Math.abs(blankWin.rightBlank - 15) < 1e-6).toBe(true);
  expect(blankWin.visibleCount).toBe(25);

  // Fractional pan stays pinned to the exact bar when history prepends.
  const smooth = moveViewport(rows, { first: null, count: 40 }, -10.35);
  const beforeWin = viewportWindow(rows, smooth);
  const prepended = [candle(1), candle(2), candle(3), ...rows];
  const afterWin = viewportWindow(prepended, smooth);
  expect(Math.abs((afterWin.viewStart - beforeWin.viewStart) - 3) < 1e-6).toBe(true);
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

test("modifies position TP/SL while preserving opposite protection and validating direction", async () => {
  setLocale("zh-CN");
  const bodies: unknown[] = [];
  const base = venueFixture();
  const api = {
    ...base,
    positions: async () => [{ ...holding, takeProfit: "2635.00" }],
    modify: async (order: { orderId: string; takeProfit?: string; stopLoss?: string }) => {
      bodies.push(order);
      return { orderId: order.orderId };
    },
  };
  const session = new CfdSession(api);
  const res = await session.modifyProtection(holding.positionId, { stopLoss: "2615.00" });
  expect(res.status).toBe("updated");
  expect(bodies).toEqual([{ orderId: holding.positionId, takeProfit: "2635.00", stopLoss: "2615.00" }]);
  await expect(session.modifyProtection(holding.positionId, { stopLoss: "2625.00" })).rejects.toThrow("止盈止损");
});

test("shows polished position line, hides Chinese symbol name and fills disclaimer, and closes from position line", async () => {
  const app = await open("./fixtures/ChartSession.tsx", { locale: "zh-CN", width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:chart-position-position-1");
  const text = app.texts().join(" ");
  expect(text).toContain("-3.00 USD");
  expect(text).not.toContain("CFD 历史订单未提供逐笔");
  expect(app.shows("id:chart-position-tpsl-position-1")).toBe(true);
  expect(app.shows("id:chart-position-close-position-1")).toBe(true);

  // Close position directly from the position line button.
  await app.press("id:chart-position-close-position-1");
  await app.waitFor("id:close-position-dialog");
  await app.press("id:close-dialog-confirm");
  await app.waitFor("id:close-position-dialog", { state: "gone" });
  await app.waitFor("id:chart-position-position-1", { state: "gone" });
});

test("drags position line vertically to set TP/SL and re-drags TP line to adjust it, while distant TP never squashes K-lines", async () => {
  const app = await open("./fixtures/ChartSession.tsx", { locale: "zh-CN", width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:chart-position-drag-position-1");

  // Drag position line up to create a Take Profit.
  await app.drag("id:chart-position-drag-position-1", { y: -70 });
  await app.waitFor("id:protection-confirm-dialog");
  expect(app.texts().join(" ")).toContain("确认设置止盈");
  await app.press("id:protection-dialog-confirm");
  await app.waitFor("id:protection-confirm-dialog", { state: "gone" });
  await app.waitFor("id:chart-tp-position-1");

  // Drag position line down to create a Stop Loss.
  await app.drag("id:chart-position-drag-position-1", { y: 70 });
  await app.waitFor("id:protection-confirm-dialog");
  expect(app.texts().join(" ")).toContain("确认设置止损");
  await app.press("id:protection-dialog-confirm");
  await app.waitFor("id:protection-confirm-dialog", { state: "gone" });
  await app.waitFor("id:chart-sl-position-1");

  // Re-drag the TP pill to adjust the Take Profit price.
  await app.drag("id:chart-tp-position-1", { y: -35 });
  await app.waitFor("id:protection-confirm-dialog");
  expect(app.texts().join(" ")).toContain("确认调整止盈");
  await app.press("id:protection-dialog-confirm");
  await app.waitFor("id:protection-confirm-dialog", { state: "gone" });
  await app.waitFor("id:chart-tp-position-1");
});

test("distant TP/SL is kept off-screen instead of compressing the K-line scale", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: { language: "zh-Hans" },
    width: 1280,
    height: 820,
    platform: "macos",
    network: {
      ...await liveNetwork(),
      "https://api.bitget.com/api/v3/cfd/trade/current-positions": {
        body: { code: "00000", data: [{ ...holding, takeProfit: "3500.00", stopLoss: "1800.00" }] },
      },
    },
  });
  await enterCredentials(app);
  await app.waitFor("id:chart-position-position-1");
  // Distant TP/SL (3500 / 1800 vs ~2620 candles) must NOT be forced onto the visible Y scale.
  expect(app.shows("id:chart-tp-position-1")).toBe(false);
  expect(app.shows("id:chart-sl-position-1")).toBe(false);
  // Chart header must not show the Chinese symbol name "现货黄金" (only the watchlist row shows it once).
  expect(app.texts().filter(t => t === "现货黄金").length).toBe(1);
});

test("panning to the left boundary fetches history, dragging left opens blank space, and fullscreen preserves range", async () => {
  const app = await open("./fixtures/ChartSession.tsx", { locale: "zh-CN", width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:kline-canvas");
  await app.press("id:symbol-item-XAGUSD");
  await app.waitFor("text:55/100根");

  // Drag left to leave blank space on the right -> fewer than 55 bars visible out of 100.
  const width = app.layout("id:kline-canvas")!.width;
  await app.drag("id:kline-canvas", { x: -Math.floor(width * 0.25) });
  await app.wait(100);
  const blankCountText = app.texts().find(t => /^\d+\/100根$/.test(t));
  expect(blankCountText).toBeDefined();
  expect(Number(blankCountText!.split("/")[0])).toBeLessThan(55);

  // Drag right to pan back into history and trigger seamless auto-fetch.
  for (let i = 0; i < 3; i++) await app.drag("id:kline-canvas", { x: Math.floor(width * 0.32) });
  await app.waitFor("text:55/200根");
  await app.hover("id:chart-fullscreen");
  const stamp = app.texts().find(t => /^\d\d-\d\d \d\d:\d\d$/.test(t));
  expect(Boolean(stamp)).toBe(true);
  await app.press("id:chart-fullscreen");
  await app.waitFor("text:退出全屏");
  await app.wait(750);
  await app.press("id:chart-fullscreen");
  await app.waitFor("id:topbar-refresh-btn");
  await app.wait(750);
  await app.hover("id:chart-fullscreen");
  expect(app.texts()).toContain(stamp);
  await app.press("id:topbar-refresh-btn");
  await app.waitFor("text:55/200根");
  expect(app.texts()).toContain(stamp);
});

test("opens chart fullscreen, switches symbol via picker, and places default limit sell from right-axis plus popover", async () => {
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

  // Click the right-axis `+` button -> popover opens in default Limit mode -> submit Sell Limit.
  await app.waitFor("id:chart-axis-plus");
  await app.press("id:chart-axis-plus");
  await app.waitFor("id:chart-quick-order-popover");
  expect(app.shows("id:quick-order-price")).toBe(true);
  await app.press("id:quick-order-sell");
  await app.waitFor("id:order-confirm-dialog");
  const confirmText = app.texts().join(" ");
  expect(confirmText).toContain("卖出 / 做空");
  expect(confirmText).toContain("限价单");
  expect(confirmText).toContain("EURUSD");
  await app.press("id:confirm-order-submit");
  await app.waitFor("id:status-notice");
  expect(app.texts().join(" ")).toContain("已提交");
});


test("localizes chart quick orders and protection confirmations in English", async () => {
  const app = await open("./fixtures/ChartSession.tsx", { locale: "en-US", storage: { chartTestLocale: "en" }, width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:chart-axis-plus");
  await app.press("id:chart-axis-plus");
  await app.waitFor("id:chart-quick-order-popover");
  expect(app.texts().join(" ")).toContain("XAUUSD quick order");
  expect(app.texts().join(" ")).toContain("Limit buy");
  expect(app.texts().join(" ")).not.toContain("快捷下单");
  await app.press("id:quick-order-close");
  await app.drag("id:chart-position-drag-position-1", { y: -70 });
  await app.waitFor("id:protection-confirm-dialog");
  expect(app.texts().join(" ")).toContain("Confirm take profit");
  expect(app.texts().join(" ")).toContain("Estimated PnL");
  expect(app.texts().join(" ")).not.toContain("止盈");
});
