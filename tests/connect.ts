import { open } from "nsh/test";

export const infoUrl = "https://api.bitget.com/api/v3/account/info";
export const paperNetwork = {
  [infoUrl]: { body: { code: "00000", data: { permType: "read-only", permissions: [] } } },
};

export async function enterCredentials(app: Awaited<ReturnType<typeof open>>) {
  await app.waitFor("id:account-dialog");
  await app.waitFor("text:验证并连接");
  await app.press("id:remember-credentials");
  await app.type("id:input-api-key", "fixture-key");
  await app.type("id:input-api-secret", "fixture-secret");
  await app.type("id:input-api-passphrase", "fixture-pass");
  await app.press("id:connect-account-btn");
}
