import { expect, open, test } from "nsh/test";

import { enterCredentials, infoUrl, paperNetwork } from "./tests/connect";
import { demoApi } from "./cfd/demo";

const desktop = { width: 1280, height: 800, platform: "macos" as const };

test("requires setup on first launch and keeps rejected keys at the gate", async () => {
  const app = await open("./App.tsx", { ...desktop, network: {
    [infoUrl]: { body: { code: "40009" } },
  } });
  await app.keyboard.press("escape");
  await app.keyboard.press("mod+2");
  expect(app.shows("id:account-dialog")).toBe(true);
  expect(app.shows("id:use-demo-btn")).toBe(false);
  expect(app.shows("id:app-root")).toBe(false);
  await app.press("id:connect-account-btn");
  expect(app.requests().length).toBe(0);
  await enterCredentials(app);
  await app.waitFor("text:API 签名错误 (40009)");
  expect(app.shows("id:app-root")).toBe(false);
  expect(app.requests().length).toBe(1);
  const reopened = await open("./App.tsx", { ...desktop, storage: app.storage() });
  await reopened.waitFor("id:account-dialog");
  expect(reopened.requests().length).toBe(0);
});

const cfdUrl = "https://api.bitget.com/api/v3/cfd/";
async function marketNetwork(permType: string) {
  const demo = demoApi();
  const symbol = "XAUUSD";
  const rule = { ...(await demo.instruments())[0], symbol, contractSize: "100.0" };
  const quote = { ...(await demo.tickers())[0], symbol, bid1: "2999.90", ask1: "3000.00" };
  const ok = (data: unknown) => ({ body: { code: "00000", data } });
  return {
    [infoUrl]: ok({ permType, permissions: ["uta_trade"] }),
    [cfdUrl + "account/instruments"]: ok([{ ...rule, symbol: "XAUUSD.s" }, rule, { ...rule, symbol: "XAUUSD.pro" }]),
    [cfdUrl + "market/tickers*"]: ok([{ ...quote, symbol: "XAUUSD.s" }, quote, { ...quote, symbol: "XAUUSD.pro" }]),
    [cfdUrl + "market/history-candlestick*"]: ok([]),
    [cfdUrl + "account/fund-detail"]: ok({ ...await demo.funds(), equity: "4567" }),
    [cfdUrl + "trade/current-positions"]: ok([]),
    [cfdUrl + "trade/unfilled-order*"]: ok([]),
    [cfdUrl + "trade/history-order*"]: ok({ list: [] }),
  };
}

const denied = { body: { code: "40014" } };
const classicInfoUrl = "https://api.bitget.com/api/v2/spot/account/info";

function fixtureKeychain(development = true) {
  const reads: string[] = [];
  let writes = 0;
  const modules = {
    nsh: { appInfo: { development } },
    process: {
      platform: "macos",
      spawn: () => { writes++; return null; },
      run: (_command: string, args: string[]) => {
        const slot = args[args.indexOf("-a") + 1];
        reads.push(slot);
        const creds = { apiKey: slot, secret: "fixture-secret", passphrase: "fixture-pass" };
        return { code: 0, stdout: Buffer.from(JSON.stringify(creds)).toString("base64") };
      },
    },
  };
  return { modules, reads, writes: () => writes };
}

test("restores remembered paper and live accounts after verification and honors opting out", async () => {
  const { modules, reads, writes } = fixtureKeychain();
  const network = await marketNetwork("read_and_write");
  const app = await open("./App.tsx", { ...desktop, network, modules });
  await app.waitFor("text:验证并连接");
  expect(reads).toHaveLength(0);
  await app.press("id:keychain-load-btn");
  await app.waitFor("text:已载入保存的凭证");
  await app.press("id:paper-trading");
  await app.waitFor("text:验证并连接");
  await app.press("id:connect-account-btn");
  await app.waitFor("text:模拟账户 · Bitget 行情");
  expect(writes()).toBe(0);
  expect(reads).toEqual(["single-account"]);
  expect(JSON.stringify(app.storage())).not.toContain("fixture-secret");
  const next = await open("./App.tsx", { ...desktop, storage: app.storage(), network, modules });
  await next.waitFor("text:模拟账户 · Bitget 行情");
  expect(next.shows("id:account-dialog")).toBe(false);
  expect(reads).toEqual(["single-account", "single-account"]);
  expect(next.requests().filter(r => r.url === infoUrl)).toHaveLength(1);
  expect(next.requests().filter(r => r.url === cfdUrl + "account/instruments")).toHaveLength(0);
  expect(next.requests().every(r => r.method === "GET")).toBe(true);
  await next.press("id:topbar-connect-btn");
  await next.press("id:paper-trading");
  await next.press("id:connect-account-btn");
  await next.waitFor("text:实盘账户 · 已连接");
  const release = { ...modules, nsh: { appInfo: { development: false } } };
  const live = await open("./App.tsx", { ...desktop, storage: next.storage(), modules: release,
    network: { ...network, [infoUrl]: { ...network[infoUrl], delay: 850 } },
  });
  await live.waitFor("id:startup-indicator");
  expect(live.shows("id:app-root")).toBe(false);
  expect(live.shows("id:account-dialog")).toBe(false);
  await live.waitFor("text:实盘账户 · 已连接");
  await live.waitFor("text:3000.00");
  expect(live.requests().filter(r => r.url === cfdUrl + "account/instruments")).toHaveLength(0);
  expect(live.requests().filter(r => r.url === infoUrl)).toHaveLength(1);
  expect(live.requests().some(r => r.url === cfdUrl + "account/fund-detail")).toBe(true);
  expect(live.shows("id:startup-indicator")).toBe(false);
  expect(live.shows("id:account-dialog")).toBe(false);
  expect(writes()).toBe(0);
  await live.press("id:topbar-connect-btn");
  await live.press("id:remember-credentials");
  await live.press("id:connect-account-btn");
  await live.waitFor("id:account-dialog", { state: "gone" });
  const manual = await open("./App.tsx", { ...desktop, storage: live.storage(), network, modules: release });
  await manual.waitFor("text:验证并连接");
  expect(manual.requests()).toHaveLength(0);
  expect(reads).toHaveLength(3);
});

test("refetches missing, expired, malformed and other-account instrument caches on startup", async () => {
  const { modules } = fixtureKeychain();
  const network = await marketNetwork("read_and_write");
  const app = await open("./App.tsx", { ...desktop, modules, network });
  await app.waitFor("text:验证并连接");
  await app.press("id:keychain-load-btn");
  await app.waitFor("text:已载入保存的凭证");
  await app.press("id:connect-account-btn");
  await app.waitFor("id:symbol-item-XAUUSD");
  const storage = app.storage();
  const key = `bitget.cfd.instruments.v1.${storage.lastConnection.split(":")[1]}`;
  const entry = JSON.parse(storage[key]);
  const beforeCache = { lastConnection: storage.lastConnection };
  for (const invalid of [
    beforeCache,
    { ...beforeCache, [key + "-other"]: storage[key] },
    { ...beforeCache, [key]: JSON.stringify({ ...entry, savedAt: Date.now() - 86_400_001 }) },
    { ...beforeCache, [key]: "{" },
    { ...beforeCache, [key]: JSON.stringify({ ...entry, instruments: [{ symbol: "XAUUSD" }] }) },
  ]) {
    const restored = await open("./App.tsx", { ...desktop, storage: invalid, modules, network });
    await restored.waitFor("id:symbol-item-XAUUSD");
    expect(restored.requests().filter(r => r.url === cfdUrl + "account/instruments")).toHaveLength(1);
    expect(JSON.parse(restored.storage()[key]).instruments).toEqual(entry.instruments);
  }
  const rejected = await open("./App.tsx", { ...desktop, storage, modules, network: {
    [infoUrl]: denied, [cfdUrl + "account/instruments"]: denied, [classicInfoUrl]: { body: { code: "40009" } },
  } });
  await rejected.waitFor("text:API 签名错误 (40009)");
  expect(rejected.shows("id:app-root")).toBe(false);
});

test("requires setup when saved credentials fail verification or disappear", async () => {
  const { modules } = fixtureKeychain();
  const network = await marketNetwork("read_and_write");
  const saved = await open("./App.tsx", { ...desktop, modules, network });
  await saved.waitFor("text:验证并连接");
  await saved.press("id:keychain-load-btn");
  await saved.waitFor("text:已载入保存的凭证");
  await saved.press("id:connect-account-btn");
  await saved.waitFor("text:实盘账户 · 已连接");
  const denied = await open("./App.tsx", { ...desktop, storage: saved.storage(), modules,
    network: { [infoUrl]: { body: { code: "40009" } } },
  });
  await denied.waitFor("text:API 签名错误 (40009)");
  expect(denied.shows("id:account-dialog")).toBe(true);
  expect(denied.shows("id:startup-indicator")).toBe(false);
  expect(denied.shows("id:app-root")).toBe(false);

  const changed = await open("./App.tsx", { ...desktop, storage: saved.storage(), network,
    modules: { ...modules, process: { ...modules.process, run: () => ({ code: 44 }) } },
  });
  await changed.waitFor("text:已保存的账户凭证已变更或移除，请重新连接");
  expect(changed.requests()).toHaveLength(0);
});

test("prefills legacy release credentials and disables reconnect if saving a changed secret fails", async () => {
  const { modules, reads, writes } = fixtureKeychain(false);
  const network = await marketNetwork("read_and_write");
  const legacy = await open("./App.tsx", { ...desktop, storage: { lastCredentialProfile: "demo" }, network, modules });
  await legacy.waitFor("text:已载入保存的凭证");
  expect(reads[reads.length - 1]).toBe("paper-account");
  await legacy.clear("id:input-api-secret");
  await legacy.type("id:input-api-secret", "replacement-secret");
  await legacy.press("id:connect-account-btn");
  await legacy.waitFor("text:模拟账户 · Bitget 行情");
  expect(writes()).toBe(1);
  expect(legacy.storage().lastConnection).toBe("demo:manual");
});

test("40014 on UTA account info still admits a verified classic key to paper trading", async () => {
  const app = await open("./App.tsx", { ...desktop, network: {
    [infoUrl]: denied, [cfdUrl + "account/instruments"]: denied,
    [classicInfoUrl]: { body: { code: "00000", data: { userId: "123", authorities: ["stow"] } } },
  } });
  await enterCredentials(app);
  await app.waitFor("text:模拟账户 · 模拟行情");
  await app.waitFor("id:symbol-item-XAUUSD");
  expect(app.requests().every(r => r.method === "GET")).toBe(true);
});

test("40014 on metadata with a successful signed CFD read uses Bitget prices in paper mode", async () => {
  const app = await open("./App.tsx", { ...desktop, network: {
    ...await marketNetwork("read_and_write"), [infoUrl]: denied,
  } });
  await enterCredentials(app);
  await app.waitFor("text:模拟账户 · Bitget 行情");
  await app.waitFor("text:3000.00");
  expect(app.requests().filter(r => r.url === cfdUrl + "account/instruments")).toHaveLength(1);
  expect(app.requests().every(r => r.method === "GET" && r.url !== classicInfoUrl && !r.url.includes("/cfd/trade/"))).toBe(true);
});

test("40014 without a successful signed read keeps the account dialog open", async () => {
  for (const [classicResponse, message] of [
    [{ code: "40014" }, "Bitget 拒绝访问 /api/v2/spot/account/info (40014)"],
    [{ code: "40009" }, "API 签名错误 (40009)"],
    [{ code: "00000", data: {} }, "Bitget 未返回经典账户 UID，无法验证凭证"],
  ] as const) {
    const app = await open("./App.tsx", { ...desktop, network: {
      [infoUrl]: denied, [cfdUrl + "account/instruments"]: denied, [classicInfoUrl]: { body: classicResponse },
    } });
    await enterCredentials(app);
    await app.waitFor(`text:${message}`);
    expect(app.shows("id:app-root")).toBe(false);
  }
});

test("a verified trade-only write key uses live tickers when account management reads return 40014", async () => {
  const app = await open("./App.tsx", { ...desktop, network: {
    ...await marketNetwork("read_and_write"), [cfdUrl + "account/instruments"]: denied,
    [cfdUrl + "account/fund-detail"]: denied,
    ["POST " + cfdUrl + "trade/place-order"]: { body: { code: "00000", data: { trxId: "fixture-trx" } } },
    [cfdUrl + "trade/unfilled-order*"]: { body: { code: "00000", data: [{ symbol: "XAUUSD", orderId: "fixture-order", trxId: "fixture-trx", orderType: "limit", side: "buy", qty: "0.01", price: "2400" }] } },
  } });
  await enterCredentials(app);
  await app.waitFor("text:实盘账户 · 已连接");
  await app.waitFor("id:symbol-item-XAUUSD");
  expect(app.shows("id:symbol-item-XAUUSD.s")).toBe(false);
  expect(app.shows("id:symbol-item-XAUUSD.pro")).toBe(false);
  await app.waitFor("text:3000.00");
  await app.press("id:type-limit-btn");
  await app.press("id:lot-preset-0.01");
  await app.clear("id:order-price-input");
  await app.type("id:order-price-input", "2400");
  expect(app.enabled("id:submit-order-btn")).toBe(true);
  await app.press("id:submit-order-btn");
  await app.press("id:confirm-order-submit");
  await app.waitFor("id:order-confirm-dialog", { state: "gone" });
  expect(app.texts().join(" ")).toContain("已挂单");
  await app.press("id:nav-tab-orders");
  await app.waitFor("id:orders-symbol-XAUUSD");
  await app.press("id:orders-symbol-XAUUSD.s");
  await app.waitFor("text:品种 XAUUSD.s · 支持单笔按 orderId 撤单");
  await app.press("id:nav-tab-account");
  await app.waitFor("text:CFD 资金详情暂不可用");
  expect(app.texts().join(" ")).toContain("Bitget 拒绝访问 /api/v3/cfd/account/fund-detail (40014)");
  expect(app.requests().some(r => r.url.includes("trade/current-positions"))).toBe(true);
  expect(app.requests().some(r => r.url.includes("market/history-candlestick"))).toBe(true);
  await app.waitFor("text:刷新中...", { state: "gone" });
  await app.press("id:topbar-connect-btn");
  await app.press("id:paper-trading");
  await app.press("id:connect-account-btn");
  await app.waitFor("text:模拟账户 · 模拟行情");
  await app.waitFor("id:symbol-item-XAUUSD");
  expect(app.requests().filter(r => r.method === "POST").map(r => r.url)).toEqual([cfdUrl + "trade/place-order"]);
});

test("funds denial shows Bitget's required scope and the connected key's reported permissions", async () => {
  const app = await open("./App.tsx", { ...desktop, network: {
    ...await marketNetwork("read_and_write"),
    [cfdUrl + "account/fund-detail"]: { body: { code: "40014", msg: "Incorrect permissions, need UTA manage read or UTA manage write permissions" } },
  } });
  await enterCredentials(app);
  await app.waitFor("text:实盘账户 · 已连接");
  await app.press("id:nav-tab-account");
  await app.waitFor("text:CFD 资金详情暂不可用");
  const content = app.texts().join(" ");
  expect(content).toContain("Bitget 要求 UTA 账户管理读取或读写权限 (40014)");
  expect(content).toContain("Bitget 返回的 Key 权限：read_and_write · uta_trade");
  expect(app.shows("id:positions-empty")).toBe(true);
  expect(app.shows("id:topbar-equity")).toBe(false);
});

test("funds signature errors identify the signing problem", async () => {
  const app = await open("./App.tsx", { ...desktop, network: {
    ...await marketNetwork("read_and_write"), [cfdUrl + "account/fund-detail"]: { body: { code: "40009" } },
  } });
  await enterCredentials(app);
  await app.press("id:nav-tab-account");
  await app.waitFor("text:API 签名错误 (40009)");
  expect(app.shows("text:缺少 UTA 账户只读权限")).toBe(false);
});

test("a read-only trading key gets Bitget prices and executes trades only in the paper account", async () => {
  const app = await open("./App.tsx", { ...desktop, network: await marketNetwork("read-only") });
  await enterCredentials(app);
  await app.waitFor("text:模拟账户 · Bitget 行情");
  await app.waitFor("text:3000.00");
  expect(app.shows("id:symbol-item-XAUUSD.s")).toBe(false);
  expect(app.shows("id:symbol-item-XAUUSD.pro")).toBe(false);
  await app.press("id:lot-preset-0.30");
  await app.press("id:submit-order-btn");
  await app.press("id:confirm-order-submit");
  await app.press("id:nav-tab-account");
  await app.waitFor("id:position-row-P1001");
  expect(app.texts()).toContain("-3.00 USD");
  expect(app.requests().filter(r => r.method === "POST" || r.url.includes("/cfd/trade/") || r.url.includes("fund-detail"))).toHaveLength(0);
});

test("a trading key opens the live account by default and can switch to paper with the same prices", async () => {
  const app = await open("./App.tsx", { ...desktop, network: await marketNetwork("read-and-write") });
  await enterCredentials(app);
  await app.waitFor("text:实盘账户 · 已连接");
  await app.waitFor("text:4,567.00 USD");
  await app.press("id:topbar-connect-btn");
  await app.press("id:paper-trading");
  await app.press("id:connect-account-btn");
  await app.waitFor("text:模拟账户 · Bitget 行情");
  await app.waitFor("text:10,000.00 USD");
  expect(app.requests().filter(r => r.method === "POST").length).toBe(0);
});

test("renders categorized watchlist defaulting to metals XAU, hides brand/bid-ask/side toggles and supports keyboard navigation", async () => {
  const app = await open("./App.tsx", { ...desktop, network: paperNetwork });
  await enterCredentials(app);
  await app.waitFor("id:symbol-item-XAUUSD");

  // Default category is metals with XAUUSD selected; brand/slogan/logo & chart side toggles are hidden.
  expect(app.shows("id:symbol-item-XAUUSD")).toBe(true);
  expect(app.shows("id:symbol-item-XAGUSD")).toBe(true);
  expect(app.shows("id:symbol-item-EURUSD")).toBe(false);
  expect(app.shows("id:symbol-item-USOIL")).toBe(false);
  expect(app.shows("id:chart-side-badge")).toBe(false);
  expect(app.shows("id:candle-side-buy")).toBe(false);
  expect(app.shows("id:candle-side-sell")).toBe(false);
  const initialTexts = app.texts();
  expect(initialTexts).toContain("2620.50");
  expect(initialTexts).toContain("2620.60");
  expect(initialTexts).not.toContain("Bitget CFD");
  expect(initialTexts).not.toContain("单账户桌面交易终端");
  expect(initialTexts).not.toContain("卖一 Bid");
  expect(initialTexts).not.toContain("买一 Ask");

  const start = initialTexts.indexOf("自选");
  expect(initialTexts.slice(start, start + 6)).toEqual(["自选", "金属", "指数", "能源", "农产品", "外汇"]);
  expect(initialTexts).not.toContain("其他");
  expect(initialTexts).not.toContain("大宗");
  await app.press("id:watchlist-cat-indices");
  await app.waitFor("id:symbol-item-NAS100");
  expect(app.shows("id:symbol-item-US500")).toBe(true);

  await app.press("id:watchlist-cat-energy");
  await app.waitFor("id:symbol-item-USOIL");
  expect(app.shows("id:symbol-item-UKOIL")).toBe(true);
  expect(app.shows("id:symbol-item-Wheat")).toBe(false);

  await app.press("id:watchlist-cat-agriculture");
  await app.waitFor("id:symbol-item-Wheat");
  expect(app.shows("id:symbol-item-USOIL")).toBe(false);

  await app.press("id:watchlist-cat-forex");
  await app.waitFor("id:symbol-item-EURUSD");
  await app.press("id:symbol-item-EURUSD");
  await app.waitFor("text:1.08512");
  expect(app.texts()).toContain("1.08524");

  // Switch K-line interval to 1h.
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

test("remembers favorite symbols and lets the user resize the market list", async () => {
  const entry = "./tests/fixtures/EdgeStatesApp.tsx";
  const app = await open(entry, desktop);
  await app.waitFor("id:symbol-item-XAUUSD");
  expect(app.texts().indexOf("自选") < app.texts().indexOf("金属")).toBe(true);
  const before = app.layout("id:watchlist-panel")!.width;
  await app.drag("label:调整行情面板宽度 >> nth=0", { x: 64 });
  expect(app.layout("id:watchlist-panel")!.width > before + 30).toBe(true);
  const resized = app.layout("id:watchlist-panel")!.width;
  await app.press("id:nav-tab-orders");
  await app.press("id:nav-tab-market");
  expect(app.layout("id:watchlist-panel")!.width).toBe(resized);
  await app.press("id:symbol-item-XAGUSD");
  await app.press("id:favorite-toggle");
  await app.press("id:watchlist-cat-favorites");
  expect(app.shows("id:symbol-item-XAUUSD")).toBe(false);
  const next = await open(entry, { ...desktop, storage: app.storage() });
  await next.waitFor("id:symbol-item-XAGUSD");
  expect(next.shows("id:symbol-item-XAUUSD")).toBe(false);
  await next.press("id:favorite-toggle");
  expect(next.shows("id:symbol-item-XAGUSD")).toBe(false);
});

test("shows other-terminal fills and settled PnL and filters all-account positions on demand", async () => {
  const venue = await marketNetwork("read_and_write");
  const holding = { positionId: "external", symbol: "EURUSD", side: "buy", qty: "1", openPrice: "1.2", unrealizedPnl: "3", totalProfit: "3" };
  const order = { orderId: "123456789012345678", symbol: "XAUUSD", side: "sell", price: "102", qty: "1", cumExecQty: "1", orderType: "market", status: "filled" };
  const settlement = { symbol: order.symbol, qty: 1, id: "ledger", orderId: order.orderId, closePrice: 102, openPrice: 100, ts: Date.now(), cashFlow: 2, fee: -0.5, swap: -0.25, balanceChange: 1.25 };
  const ok = (data: unknown) => ({ body: { code: "00000", data } });
  const app = await open("./App.tsx", { ...desktop, network: { ...venue,
    [cfdUrl + "trade/current-positions"]: ok([holding]),
    [cfdUrl + "trade/history-order*"]: ok({ list: [order] }),
    [cfdUrl + "account/financial-records*"]: ok({ list: [settlement], cursor: "" }),
  } });
  await enterCredentials(app);
  await app.waitFor("id:quick-close-external");
  await app.press("id:activity-current-only");
  expect(app.shows("id:quick-close-external")).toBe(false);
  const before = app.layout("id:activity-content")!.height;
  await app.drag("label:调整仓位面板高度", { y: -68 });
  const resized = app.layout("id:activity-content")!.height;
  expect(resized).toBeGreaterThan(before + 40);
  await app.press("label:收起面板");
  expect(app.shows("id:activity-content")).toBe(false);
  await app.press("label:展开面板");
  expect(app.layout("id:activity-content")!.height).toBe(resized);
  await app.press("id:activity-current-only");
  await app.waitFor("id:quick-close-external");
  await app.press("id:market-subtab-closed");
  await app.waitFor("id:closed-trade-" + order.orderId);
  expect(app.texts()).toContain("+1.25");
  await app.press("id:nav-tab-orders");
  await app.waitFor("id:history-order-row-" + order.orderId);
  await app.press("id:history-range-90d");
  await app.waitFor("id:history-order-row-" + order.orderId);
  expect(app.requests().every(r => r.method === "GET")).toBe(true);
});

test("places a limit order on XAUUSD, verifies margin reservation, cancels by orderId and confirms cancelled history", async () => {
  const app = await open("./App.tsx", { ...desktop, network: paperNetwork });
  await enterCredentials(app);
  await app.waitFor("id:symbol-item-XAUUSD");

  await app.press("id:type-limit-btn");
  await app.clear("id:order-qty-input");
  await app.type("id:order-qty-input", "0.30");
  await app.clear("id:order-price-input");
  await app.type("id:order-price-input", "2600.00");

  await app.press("id:submit-order-btn");
  await app.waitFor("id:order-confirm-dialog");
  expect(app.texts()).toContain("XAUUSD");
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
  const app = await open("./App.tsx", { ...desktop, network: paperNetwork });
  await enterCredentials(app);
  await app.waitFor("id:symbol-item-XAUUSD");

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

test("handles stale quotes, close-only symbols, offline indicator, and a lost response without blocking the next order", async () => {
  const app = await open("./tests/fixtures/EdgeStatesApp.tsx", desktop);
  await app.waitFor("id:symbol-item-XAUUSD");

  // EURUSD has stale quoteTime -> shows stale badge and blocks order submission.
  await app.press("id:watchlist-cat-forex");
  await app.waitFor("id:symbol-item-EURUSD");
  await app.press("id:symbol-item-EURUSD");
  await app.waitFor("id:stale-quote-badge");
  expect(app.texts().join(" ")).toContain("报价已过期");
  expect(app.enabled("id:submit-order-btn")).toBe(false);

  // USOIL is close-only (enable === "1") -> shows close-only badge and blocks opening.
  await app.press("id:watchlist-cat-energy");
  await app.waitFor("id:symbol-item-USOIL");
  await app.press("id:symbol-item-USOIL");
  await app.waitFor("text:该品种只允许平仓");
  expect(app.enabled("id:submit-order-btn")).toBe(false);

  // A timed-out write leaves the ticket available for the next explicit order.
  await app.press("id:watchlist-cat-metals");
  await app.waitFor("id:symbol-item-XAUUSD");
  await app.press("id:symbol-item-XAUUSD");
  await app.waitFor("text:2620.50");
  await app.press("id:submit-order-btn");
  await app.waitFor("id:order-confirm-dialog");
  await app.press("id:confirm-order-submit");
  await app.waitFor("id:order-confirm-dialog", { state: "gone" });
  expect(app.texts().join(" ")).toContain("未收到确认");
  expect(app.enabled("id:submit-order-btn")).toBe(true);
  await app.press("id:submit-order-btn");
  await app.press("id:confirm-order-submit");
  await app.waitFor("id:order-confirm-dialog", { state: "gone" });
  expect(app.texts().join(" ")).toContain("已成交");

  // Offline network state marks quote expired while keeping last quote time visible.
  await app.setNetworkState({ kind: "none" });
  await app.press("id:nav-tab-market");
  await app.waitFor("id:offline-indicator");
  expect(app.shows("id:stale-quote-badge")).toBe(true);
  expect(app.shows("id:quote-time-text")).toBe(true);
});
