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
  await app.keyboard.press("escape");

  // 5. Light Mode Market View + Account Connection Dialog
  await app.press("id:nav-tab-market");
  await app.press("id:theme-toggle-btn");
  await app.wait(200);
  await snap(app, "06-market-terminal-light.png");

  await app.press("id:topbar-connect-btn");
  await app.waitFor("id:account-dialog");
  await app.wait(150);
  await snap(app, "07-account-connect-dialog.png");

  // 6. Timeout feedback and stale quote state
  const edge = await open("./fixtures/EdgeStatesApp.tsx", {
    width: 1280,
    height: 820,
    locale: "zh-CN",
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
  await snap(edge, "08-timeout-and-stale-quote.png");
  expect(edge.texts().join(" ")).toContain("未收到确认");
});
