import { open } from "nsh/test";
import { venueFixture } from "./fixtures/venue";

export const infoUrl = "https://api.bitget.com/api/v3/account/info";
export async function liveNetwork() {
  const api = venueFixture();
  const base = "https://api.bitget.com/api/v3/cfd/";
  const ok = (data: unknown) => ({ body: { code: "00000", data } });
  return {
    [infoUrl]: ok({ permType: "read_and_write", permissions: ["uta_trade"] }),
    [base + "account/instruments"]: ok(await api.instruments()),
    [base + "market/tickers*"]: ok(await api.tickers()),
    [base + "market/history-candlestick*"]: ok(await api.candles("XAUUSD", "15m", "buy")),
    [base + "account/fund-detail"]: ok(await api.funds()),
    [base + "account/financial-records*"]: ok([]),
    [base + "trade/current-positions"]: ok([]),
    [base + "trade/unfilled-order*"]: ok([]),
    [base + "trade/history-order*"]: ok({ list: [] }),
  };
}

export async function enterCredentials(app: Awaited<ReturnType<typeof open>>) {
  await app.waitFor("id:account-dialog");
  await app.waitFor("text:验证并连接");
  await app.press("id:remember-credentials");
  await app.type("id:input-api-key", "fixture-key");
  await app.type("id:input-api-secret", "fixture-secret");
  await app.type("id:input-api-passphrase", "fixture-pass");
  await app.press("id:connect-account-btn");
}
