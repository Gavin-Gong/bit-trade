import { expect, open, test } from "nsh/test";

const desktop = { width: 1280, height: 800, platform: "macos" as const };

test("renders watchlist with full suffixes, switches symbols, toggles chart side and supports keyboard navigation", async () => {
  const app = await open("./App.tsx", desktop);
  await app.waitFor("id:symbol-item-XAUUSD.s");

  expect(app.shows("id:symbol-item-XAUUSD.s")).toBe(true);
  expect(app.shows("id:symbol-item-EURUSD.s")).toBe(true);
  expect(app.shows("id:symbol-item-USOIL.s")).toBe(true);
  expect(app.texts()).toContain("2620.50");
  expect(app.texts()).toContain("2620.60");
  expect(app.texts()).toContain("图表口径：买侧 (Buy/Ask)");

  // Switch symbol and verify quote updates immediately.
  await app.press("id:symbol-item-EURUSD.s");
  await app.waitFor("text:1.08512");
  expect(app.texts()).toContain("1.08524");

  // Switch K-line side to sell and interval to 1h.
  await app.press("id:candle-side-sell");
  await app.waitFor("text:图表口径：卖侧 (Sell/Bid)");
  await app.press("id:interval-1h");

  // Keyboard shortcuts across the 3 primary tabs and account dialog.
  await app.keyboard.press("mod+2");
  await app.waitFor("id:orders-view");
  expect(app.shows("id:open-orders-empty")).toBe(true);

  await app.keyboard.press("mod+3");
  await app.waitFor("id:account-view");
  expect(app.texts()).toContain("10,000.00 USD");
  expect(app.texts().join(" ")).not.toContain("划转资金");

  await app.keyboard.press("mod+k");
  await app.waitFor("id:account-dialog");
  await app.keyboard.press("escape");
  await app.waitFor("id:account-dialog", { state: "gone" });

  await app.keyboard.press("mod+1");
  await app.waitFor("id:order-ticket");
});

test("places a limit order on XAUUSD.s, verifies margin reservation, cancels by orderId and confirms cancelled history", async () => {
  const app = await open("./App.tsx", desktop);
  await app.waitFor("id:symbol-item-XAUUSD.s");

  await app.press("id:type-limit-btn");
  await app.clear("id:order-qty-input");
  await app.type("id:order-qty-input", "0.30");
  await app.clear("id:order-price-input");
  await app.type("id:order-price-input", "2600.00");

  await app.press("id:submit-order-btn");
  await app.waitFor("id:order-confirm-dialog");
  expect(app.texts()).toContain("XAUUSD.s");
  expect(app.texts()).toContain("0.30 手");
  expect(app.texts()).toContain("2600.00");

  await app.press("id:confirm-order-submit");
  await app.waitFor("id:order-confirm-dialog", { state: "gone" });
  await app.waitFor("id:status-notice");
  expect(app.texts().join(" ")).toContain("已挂单");
  expect(app.texts().join(" ")).toContain("T1001");
  expect(app.texts().join(" ")).toContain("9,220.00");

  // Inspect open order in Orders view and cancel it by orderId.
  await app.press("id:nav-tab-orders");
  await app.waitFor("id:open-order-row-O1001");
  expect(app.texts().join(" ")).toContain("orderId: O1001");
  expect(app.texts().join(" ")).toContain("trxId: T1001");

  await app.press("id:cancel-order-btn-O1001");
  await app.waitFor("id:cancel-confirm-dialog");
  await app.press("id:cancel-dialog-confirm");
  await app.waitFor("id:cancel-confirm-dialog", { state: "gone" });
  await app.waitFor("id:open-orders-empty");

  expect(app.shows("id:history-order-row-O1001")).toBe(true);
  expect(app.texts()).toContain("已撤销");
  expect(app.texts().join(" ")).toContain("10,000.00");
});

test("opens a market position, partially closes, checks remaining qty, then fully closes and settles balance", async () => {
  const app = await open("./App.tsx", desktop);
  await app.waitFor("id:symbol-item-XAUUSD.s");

  await app.press("id:lot-preset-0.30");
  await app.press("id:submit-order-btn");
  await app.waitFor("id:order-confirm-dialog");
  await app.press("id:confirm-order-submit");
  await app.waitFor("id:order-confirm-dialog", { state: "gone" });
  await app.waitFor("id:status-notice");
  expect(app.texts().join(" ")).toContain("已成交");

  // Go to Account & Positions view and verify PnL and positionId.
  await app.press("id:nav-tab-account");
  await app.waitFor("id:position-row-P1001");
  expect(app.texts()).toContain("-3.00 USD");
  expect(app.texts()).toContain("0.30 手");

  // Partial close 0.10 lot -> 0.2 remaining.
  await app.press("id:close-position-btn-P1001");
  await app.waitFor("id:close-position-dialog");
  await app.clear("id:close-qty-input");
  await app.type("id:close-qty-input", "0.10");
  expect(app.texts().join(" ")).toContain("预计剩余：0.2 手（部分平仓）");
  await app.press("id:close-dialog-confirm");
  await app.waitFor("id:close-position-dialog", { state: "gone" });
  await app.waitFor("text:0.2 手");

  // Full close remaining 0.2 lot -> position disappears and balance settles to 9,997.00 USD.
  await app.press("id:close-position-btn-P1001");
  await app.waitFor("id:close-position-dialog");
  await app.press("id:close-preset-全部");
  expect(app.texts().join(" ")).toContain("预计剩余：0 手（全部平仓）");
  await app.press("id:close-dialog-confirm");
  await app.waitFor("id:close-position-dialog", { state: "gone" });
  await app.waitFor("id:positions-empty");
  expect(app.texts()).toContain("9,997.00 USD");
});

test("handles stale quotes, close-only symbols, offline indicator, and pending_review lock/unlock cleanly", async () => {
  const app = await open("./tests/fixtures/EdgeStatesApp.tsx", desktop);
  await app.waitFor("id:symbol-item-XAUUSD.s");

  // EURUSD.s has stale quoteTime -> shows stale badge and blocks order submission.
  await app.press("id:symbol-item-EURUSD.s");
  await app.waitFor("id:stale-quote-badge");
  expect(app.texts().join(" ")).toContain("报价已过期");
  expect(app.enabled("id:submit-order-btn")).toBe(false);

  // USOIL.s is close-only (enable === "1") -> shows close-only badge and blocks opening.
  await app.press("id:symbol-item-USOIL.s");
  await app.waitFor("text:该品种只允许平仓");
  expect(app.enabled("id:submit-order-btn")).toBe(false);

  // Switch back to XAUUSD.s and trigger a write timeout -> pending_review banner locks writes.
  await app.press("id:symbol-item-XAUUSD.s");
  await app.waitFor("text:2620.50");
  await app.press("id:submit-order-btn");
  await app.waitFor("id:order-confirm-dialog");
  await app.press("id:confirm-order-submit");
  await app.waitFor("id:pending-review-banner");
  expect(app.enabled("id:submit-order-btn")).toBe(false);

  // User can still browse Orders while locked, then manually acknowledge review to unlock.
  await app.press("id:pending-goto-orders");
  await app.waitFor("id:orders-view");
  await app.press("id:open-ack-review-btn");
  await app.waitFor("id:ack-review-dialog");
  await app.press("id:ack-dialog-confirm");
  await app.waitFor("id:pending-review-banner", { state: "gone" });

  // Offline network state marks quote expired while keeping last quote time visible.
  await app.setNetworkState({ kind: "none" });
  await app.press("id:nav-tab-market");
  await app.waitFor("id:offline-indicator");
  expect(app.shows("id:stale-quote-badge")).toBe(true);
  expect(app.shows("id:quote-time-text")).toBe(true);
});
