import { expect, open, test } from "nsh/test";

import { enterCredentials, infoUrl, liveNetwork } from "./connect";
import { holding, pendingOrder, venueFixture } from "./fixtures/venue";

const desktop = { locale: "zh-CN", width: 1280, height: 800, platform: "macos" as const };
const cfdUrl = "https://api.bitget.com/api/v3/cfd/";

async function openConnectedApp(extraOptions?: { clock?: Record<string, never>; storage?: Record<string, string> }) {
  const ok = (data: unknown) => ({ body: { code: "00000", data } });
  const network = {
    ...await liveNetwork(),
    [cfdUrl + "trade/unfilled-order*"]: ok([pendingOrder]),
    [cfdUrl + "trade/current-positions"]: ok([holding]),
    ["POST " + cfdUrl + "trade/place-order"]: ok({ trxId: pendingOrder.trxId }),
    ["POST " + cfdUrl + "trade/cancel-order"]: ok(null),
    ["POST " + cfdUrl + "trade/close-positions"]: ok(null),
  };
  const app = await open("../App.tsx", { ...desktop, ...extraOptions, network });
  await app.waitFor("id:account-dialog");
  await app.press("id:remember-credentials");
  await app.type("id:input-api-key", "fixture-key");
  await app.type("id:input-api-secret", "fixture-secret");
  await app.type("id:input-api-passphrase", "fixture-pass");
  await app.press("id:connect-account-btn");
  await app.waitFor("id:symbol-item-XAUUSD");
  return app;
}

test("topbar shows Bitget pill, removes refresh/theme/key icons, and opens Settings dialog", async () => {
  const app = await openConnectedApp();
  expect(app.shows("id:mode-pill")).toBe(true);
  expect(app.texts()).toContain("Bitget");
  expect(app.texts()).not.toContain("实盘账户 · 已连接");
  expect(app.shows("id:topbar-refresh-btn")).toBe(false);
  expect(app.shows("id:theme-toggle-btn")).toBe(false);
  expect(app.shows("id:topbar-connect-btn")).toBe(false);
  expect(app.shows("id:topbar-settings-btn")).toBe(true);

  // Clicking top-left Bitget pill opens Settings directly to Bitget Auth tab.
  await app.press("id:mode-pill");
  await app.waitFor("id:settings-dialog");
  expect(app.shows("id:connect-account-btn")).toBe(true);
  expect(app.texts()).toContain("已授权连接 Bitget UTA 实盘账户");
  await app.keyboard.press("escape");
  await app.waitFor("id:settings-dialog", { state: "gone" });

  // Shortcut mod+, opens Settings dialog.
  await app.keyboard.press("mod+,");
  await app.waitFor("id:settings-dialog");
  await app.press("id:settings-dialog-close");
  await app.waitFor("id:settings-dialog", { state: "gone" });
});

async function waitEnabled(app: Awaited<ReturnType<typeof open>>, selector: string) {
  for (let i = 0; i < 60; i++) {
    if (app.shows(selector) && app.enabled(selector)) return;
    await app.wait(50);
  }
  expect(app.enabled(selector)).toBe(true);
}

test("toggles order, cancel, and close confirmation dialogs and persists preference", async () => {
  const app = await openConnectedApp();

  // Turn off order, cancel, and close confirmations.
  await app.press("id:topbar-settings-btn");
  await app.waitFor("id:settings-pane-trading");
  expect(app.shows("id:settings-confirm-warning")).toBe(false);
  await app.press("id:setting-confirm-order");
  await app.press("id:setting-confirm-cancel");
  await app.press("id:setting-confirm-close");
  await app.waitFor("id:settings-confirm-warning");
  await app.press("id:settings-dialog-close");

  // Submitting order executes directly without confirmation modal.
  await app.press("id:submit-order-btn");
  expect(app.shows("id:order-confirm-dialog")).toBe(false);
  await app.waitFor("id:status-notice");
  expect(app.requests().some((r) => r.method === "POST" && r.url === cfdUrl + "trade/place-order")).toBe(true);

  // Canceling open order executes directly without cancel dialog.
  await app.press("id:nav-tab-orders");
  await app.waitFor("id:cancel-order-btn-order-1");
  await waitEnabled(app, "id:cancel-order-btn-order-1");
  await app.press("id:cancel-order-btn-order-1");
  expect(app.shows("id:cancel-confirm-dialog")).toBe(false);
  await waitEnabled(app, "id:cancel-order-btn-order-1");
  expect(app.requests().some((r) => r.method === "POST" && r.url === cfdUrl + "trade/cancel-order")).toBe(true);

  // Closing position executes directly without close dialog.
  await app.press("id:nav-tab-account");
  await app.waitFor("id:close-position-btn-position-1");
  await waitEnabled(app, "id:close-position-btn-position-1");
  await app.press("id:close-position-btn-position-1");
  expect(app.shows("id:close-position-dialog")).toBe(false);
  await waitEnabled(app, "id:close-position-btn-position-1");
  expect(app.requests().some((r) => r.method === "POST" && r.url === cfdUrl + "trade/close-positions")).toBe(true);

  // Settings persist in Storage.
  const saved = JSON.parse(app.storage().appSettings);
  expect(saved.confirmOrder).toBe(false);
  expect(saved.confirmCancel).toBe(false);
  expect(saved.confirmClose).toBe(false);
  expect(saved.confirmProtection).toBe(true);
});

test("changes quote refresh frequency and supports pausing auto-refresh", async () => {
  const api = venueFixture();
  const ok = (data: unknown) => ({ body: { code: "00000", data } });
  const app = await open("../App.tsx", {
    ...desktop,
    clock: {},
    network: {
      [infoUrl]: ok({ permType: "read_and_write", permissions: ["uta_trade"] }),
      [cfdUrl + "account/instruments"]: ok(await api.instruments()),
      [cfdUrl + "market/tickers*"]: ok(await api.tickers()),
      [cfdUrl + "market/history-candlestick*"]: ok([]),
      [cfdUrl + "account/fund-detail"]: ok(await api.funds()),
      [cfdUrl + "trade/current-positions"]: ok([]),
      [cfdUrl + "trade/unfilled-order*"]: ok([]),
      [cfdUrl + "trade/history-order*"]: ok({ list: [] }),
    },
  });
  await enterCredentials(app);
  await app.waitFor("id:symbol-item-XAUUSD");
  const clock = app.clock!;
  const quoteCount = () => app.requests().filter((r) => r.url === cfdUrl + "market/tickers").length;

  // Switch refresh interval to 3s.
  await app.press("id:topbar-settings-btn");
  await app.press("id:settings-tab-market");
  await app.press("id:setting-refresh-3000");
  await app.press("id:settings-dialog-close");

  const after3sSet = quoteCount();
  await clock.runFor(2000);
  expect(quoteCount()).toBe(after3sSet);
  await clock.runFor(1000);
  expect(quoteCount()).toBe(after3sSet + 1);

  // Switch refresh interval to Paused (0).
  await app.press("id:topbar-settings-btn");
  await app.press("id:setting-refresh-0");
  await app.press("id:settings-dialog-close");

  const pausedCount = quoteCount();
  await clock.runFor(10000);
  expect(quoteCount()).toBe(pausedCount);
  expect(JSON.parse(app.storage().appSettings).quoteRefreshMs).toBe(0);
});

test("toggles market workspace panels, guards the last visible panel, resets layout, and persists", async () => {
  const app = await openConnectedApp();
  expect(app.shows("id:watchlist-panel")).toBe(true);
  expect(app.shows("id:quote-header")).toBe(true);
  expect(app.shows("id:activity-panel")).toBe(true);
  expect(app.shows("id:order-ticket")).toBe(true);

  await app.press("id:topbar-settings-btn");
  await app.press("id:settings-tab-market");
  await app.press("id:setting-panel-list");
  await app.press("id:setting-panel-order");
  await app.press("id:setting-panel-positions");
  await app.waitFor("id:reset-panels-btn");

  // Last remaining panel (chart) cannot be turned off.
  expect(app.enabled("id:setting-panel-chart")).toBe(false);

  await app.press("id:settings-dialog-close");
  expect(app.shows("id:watchlist-panel")).toBe(false);
  expect(app.shows("id:order-ticket")).toBe(false);
  expect(app.shows("id:activity-panel")).toBe(false);
  expect(app.shows("id:quote-header")).toBe(true);

  // Verify persistence in storage and reset layout.
  expect(JSON.parse(app.storage().appSettings).panels).toEqual({
    list: false,
    chart: true,
    order: false,
    positions: false,
  });

  await app.press("id:topbar-settings-btn");
  await app.press("id:reset-panels-btn");
  await app.press("id:settings-dialog-close");
  expect(app.shows("id:watchlist-panel")).toBe(true);
  expect(app.shows("id:order-ticket")).toBe(true);
  expect(app.shows("id:activity-panel")).toBe(true);
  expect(app.shows("id:quote-header")).toBe(true);

  // Hide chart only -> positions panel stays visible in center.
  await app.press("id:topbar-settings-btn");
  await app.press("id:preview-panel-chart");
  await app.press("id:settings-dialog-close");
  expect(app.shows("id:quote-header")).toBe(false);
  expect(app.shows("id:activity-panel")).toBe(true);
  expect(app.shows("id:watchlist-panel")).toBe(true);
  expect(app.shows("id:order-ticket")).toBe(true);
});

test("switches color theme, light/dark mode, and language in Appearance settings and restores them", async () => {
  const app = await openConnectedApp();

  await app.press("id:topbar-settings-btn");
  await app.press("id:settings-tab-appearance");
  await app.press("id:appearance-dark");
  await app.press("id:theme-preset-bitget");
  await app.press("id:language-en");
  await app.waitFor("text:Color Theme");
  await app.press("id:theme-preset-gold");
  await app.press("id:appearance-light");

  const saved = JSON.parse(app.storage().appSettings);
  expect(saved.appearance).toBe("light");
  expect(saved.theme).toBe("gold");
  expect(app.storage().language).toBe("en");

  // Reopen with saved storage and verify settings restore cleanly.
  const reopened = await openConnectedApp({ storage: app.storage() });
  await reopened.press("id:topbar-settings-btn");
  await reopened.waitFor("text:Trading");
  await reopened.press("id:settings-tab-appearance");
  await reopened.waitFor("text:Obsidian Gold");
  await reopened.press("id:theme-preset-default");
  await reopened.press("id:appearance-system");
  expect(JSON.parse(reopened.storage().appSettings).theme).toBe("default");
  expect(JSON.parse(reopened.storage().appSettings).appearance).toBe("system");
});
