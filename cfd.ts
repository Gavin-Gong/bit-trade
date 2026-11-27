import { createHash } from "crypto";
import { Storage } from "nsh";
import { liveApi } from "./cfd/bitget";
import { demoApi } from "./cfd/demo";
import type { MarketData } from "./cfd/demo";
import { BitgetError } from "./cfd/model";
import type { Credentials, Instrument } from "./cfd/model";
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
  initialInstruments?: Instrument[];
  quoteWatchlist?: boolean;
  warning?: string;
  paperSession: () => CfdSession;
}

export async function connectAccount(credentials: Credentials): Promise<ConnectedAccount> {
  const api = liveApi(credentials);
  let access;
  let warning: string | undefined;
  try {
    access = await api.access();
  } catch (error) {
    if (!(error instanceof BitgetError && error.code === "40014")) throw error;
    warning = "Bitget 拒绝读取 UTA 权限列表 (40014)，暂用模拟账户。";
  }

  let initialInstruments: Instrument[] | undefined;
  if (access?.market !== false) {
    try {
      initialInstruments = await api.instruments();
    } catch (error) {
      if (!(error instanceof BitgetError && error.code === "40014")) throw error;
      // A denial alone does not authenticate a key. A successful signed account read does.
      if (!access) await api.verifyClassicAccount();
      warning = access?.trade
        ? "已连接实盘。读取品种规格需要 UTA 账户管理读取权限；启用后重新连接即可下单和平仓。"
        : "读取 CFD 品种规格需要 UTA 账户管理读取权限，当前使用本地模拟交易。";
    }
  }
  const live = access?.trade === true;
  const quoteWatchlist = live && initialInstruments === undefined;
  const market = live || initialInstruments !== undefined ? "bitget" : "local";
  const paperSession = () => createDemoSession(initialInstruments !== undefined ? api : undefined);
  return {
    mode: live ? "live" : "demo",
    session: live ? createLiveSession(credentials, api) : paperSession(),
    market, initialInstruments, quoteWatchlist, warning, paperSession,
  };
}
