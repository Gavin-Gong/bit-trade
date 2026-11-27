import { createHash } from "crypto";
import { Storage } from "nsh";
import { liveApi } from "./cfd/bitget";
import { demoApi } from "./cfd/demo";
import type { MarketData } from "./cfd/demo";
import type { Credentials } from "./cfd/model";
import { CfdSession } from "./cfd/session";
import type { PendingTrade } from "./cfd/session";

export * from "./cfd/model";
export * from "./cfd/session";
export { loadCredentials, saveCredentials, forgetCredentials } from "./cfd/credentials";

export function createDemoSession(market?: MarketData) {
  let pending: PendingTrade | null = null;
  return new CfdSession(demoApi(market), { read: async () => pending, write: async value => { pending = value; } });
}
// Reconnecting in the same app can overlap an earlier session's in-flight submission.
const accountGates = new Map<string, { busy: boolean }>();
export function createLiveSession(credentials: Credentials, api = liveApi({ ...credentials })) {
  const key = "cfd.pending." + createHash("sha256").update(credentials.apiKey).digest("hex");
  const gate = accountGates.get(key) ?? { busy: false };
  accountGates.set(key, gate);
  return new CfdSession(api, {
    async read() {
      const stored = await Storage.getItem(key);
      return stored === null ? null : JSON.parse(stored) as PendingTrade;
    },
    write: value => value === null ? Storage.removeItem(key) : Storage.setItem(key, JSON.stringify(value)),
  }, gate);
}

export interface ConnectedAccount {
  mode: "live" | "demo";
  session: CfdSession;
  market: "bitget" | "local";
  paperSession: () => CfdSession;
}

export async function connectAccount(credentials: Credentials): Promise<ConnectedAccount> {
  const api = liveApi(credentials);
  const access = await api.access();
  const paperSession = () => createDemoSession(access.market ? api : undefined);
  return {
    mode: access.trade ? "live" : "demo",
    session: access.trade ? createLiveSession(credentials, api) : paperSession(),
    market: access.market ? "bitget" : "local",
    paperSession,
  };
}
