import { expect, open, test } from "nsh/test";

import { enterCredentials, liveNetwork } from "./connect";

import { holding, pendingOrder } from "./fixtures/venue";

const outDir = ".nsh/macos-shots";

async function snap(app: Awaited<ReturnType<typeof open>>, name: string) {
  try {
    await app.screenshot(`${outDir}/${name}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!msg.includes("real platform") && !msg.includes("UNSUPPORTED")) throw e;
  }
}

test("verifies macOS UI layout, modals, dark/light themes and edge states", async () => {
  const app = await open("../App.tsx", {
    network: { ...await liveNetwork(),
      "https://api.bitget.com/api/v3/cfd/trade/unfilled-order*": { body: { code: "00000", data: [pendingOrder] } },
      "https://api.bitget.com/api/v3/cfd/trade/current-positions": { body: { code: "00000", data: [holding] } },
    },
    width: 1280,
    height: 820,
    locale: "zh-CN",
    storage: { language: "zh-Hans" },
    platform: "macos",
    colorScheme: "dark",
  });
  await enterCredentials(app);
  await app.waitFor("id:symbol-item-XAUUSD");
  await app.wait(250);

  // 1. Main Market Terminal (Dark Mode)
  await snap(app, "01-market-terminal-dark.png");

  // 2. Limit Order with TP/SL -> Confirmation Modal
  await app.press("id:type-limit-btn");
  await app.clear("id:order-qty-input");
  await app.type("id:order-qty-input", "0.30");
  await app.clear("id:order-price-input");
  await app.type("id:order-price-input", "2600.00");
  await app.type("id:order-tp-input", "2625.00");
  await app.type("id:order-sl-input", "2590.00");
  await app.press("id:submit-order-btn");
  await app.waitFor("id:order-confirm-dialog");
  await app.wait(150);
  await snap(app, "02-order-confirm-dialog.png");

  await app.keyboard.press("escape");

  await app.press("id:nav-tab-orders");
  await app.waitFor("id:open-order-row-order-1");
  await app.wait(150);
  await snap(app, "03-orders-open-and-history.png");

  // 4. Account & Positions View + Partial Close Modal
  await app.press("id:nav-tab-account");
  await app.waitFor("id:position-row-position-1");
  await app.wait(150);
  await snap(app, "04-account-and-positions.png");

  await app.press("id:close-position-btn-position-1");
  await app.waitFor("id:close-position-dialog");
  await app.clear("id:close-qty-input");
  await app.type("id:close-qty-input", "0.10");
  await app.wait(150);
  await snap(app, "05-partial-close-dialog.png");
  await app.press("id:close-dialog-cancel");
  await app.waitFor("id:close-position-dialog", { state: "gone" });

  // 5. Settings Dialog: Trading Confirmations, Market Panels, Appearance (Light Mode + Theme), Bitget Auth
  await app.press("id:nav-tab-market");
  await app.waitFor("id:quote-header");
  await app.wait(150);
  await app.press("id:topbar-settings-btn");
  await app.waitFor("id:settings-dialog");
  await app.wait(150);
  await snap(app, "06-settings-trading-dark.png");

  await app.press("id:settings-tab-market");
  await app.waitFor("id:settings-pane-market");
  await app.wait(150);
  await snap(app, "07-settings-market-panels.png");

  // Toggle off watchlist & order ticket to verify clean custom panel layout
  await app.press("id:setting-panel-list");
  await app.press("id:setting-panel-order");
  await app.press("id:settings-dialog-close");
  await app.waitFor("id:settings-dialog", { state: "gone" });
  await app.wait(200);
  await snap(app, "07b-market-custom-panels.png");

  await app.press("id:topbar-settings-btn");
  await app.waitFor("id:settings-pane-market");
  await app.press("id:reset-panels-btn");

  await app.press("id:settings-tab-appearance");
  await app.waitFor("id:settings-pane-appearance");
  await app.press("id:theme-preset-bitget");
  await app.wait(150);
  await snap(app, "08-settings-appearance-bitget-dark.png");

  await app.press("id:appearance-light");
  await app.wait(200);
  await snap(app, "09-settings-appearance-bitget-light.png");

  await app.press("id:settings-tab-bitget");
  await app.waitFor("id:connect-account-btn");
  await app.wait(150);
  await snap(app, "10-settings-bitget-auth-light.png");

  await app.keyboard.press("escape");
  await app.waitFor("id:settings-dialog", { state: "gone" });
  await app.wait(200);
  await snap(app, "11-market-terminal-light.png");

  // 6. Timeout feedback and stale quote state
  const edge = await open("./fixtures/EdgeStatesApp.tsx", {
    width: 1280,
    height: 820,
    locale: "zh-CN",
    storage: { language: "zh-Hans" },
    platform: "macos",
    colorScheme: "dark",
  });
  await edge.waitFor("id:symbol-item-XAUUSD");
  await edge.press("id:submit-order-btn");
  await edge.waitFor("id:order-confirm-dialog");
  await edge.press("id:confirm-order-submit");
  await edge.waitFor("id:order-confirm-dialog", { state: "gone" });
  expect(edge.enabled("id:submit-order-btn")).toBe(true);
  await edge.press("id:watchlist-cat-forex");
  await edge.waitFor("id:symbol-item-EURUSD");
  await edge.press("id:symbol-item-EURUSD");
  await edge.waitFor("id:stale-quote-badge");
  await edge.wait(150);
  await snap(edge, "12-timeout-and-stale-quote.png");
  const edgeText = edge.texts().join(" ");
  expect(edgeText.includes("未收到确认") || edgeText.includes("Unconfirmed")).toBe(true);
});
