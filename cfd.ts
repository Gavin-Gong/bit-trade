import { accountFingerprint, instrumentCache } from "./cfd/instrumentCache";
import { liveApi } from "./cfd/bitget";
import { demoApi } from "./cfd/demo";
import type { MarketData } from "./cfd/demo";
import { BitgetError } from "./cfd/model";
import type { Credentials, Instrument } from "./cfd/model";
import { CfdSession } from "./cfd/session";

export { accountFingerprint } from "./cfd/instrumentCache";
export * from "./cfd/model";
export * from "./cfd/session";
export { loadCredentials, saveCredentials, forgetCredentials } from "./cfd/credentials";

export function createDemoSession(market?: MarketData) {
  return new CfdSession(demoApi(market));
}
// Reconnecting in the same app can overlap an earlier session's in-flight submission.
const accountGates = new Map<string, { busy: boolean }>();
export function createLiveSession(credentials: Credentials, api = liveApi({ ...credentials })) {
  const key = accountFingerprint(credentials);
  const gate = accountGates.get(key) ?? { busy: false };
  accountGates.set(key, gate);
  return new CfdSession(api, gate, true);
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

export function paperAccount(current: ConnectedAccount): ConnectedAccount {
  return { ...current, mode: "demo", market: current.quoteWatchlist ? "local" : current.market,
    quoteWatchlist: false, initialInstruments: current.quoteWatchlist ? undefined : current.initialInstruments,
    warning: current.mode === "live" ? undefined : current.warning, session: current.paperSession() };
}

export async function connectAccount(credentials: Credentials, options: { restore?: "demo" | "live" } = {}): Promise<ConnectedAccount> {
  const api = liveApi(credentials);
  const cache = instrumentCache(credentials);
  const cached = options.restore ? cache.read() : Promise.resolve(undefined);
  // Overlap a cold live restore with permission verification.
  const preload = options.restore === "live" ? cached.then(list => list ? undefined : api.instruments()) : undefined;
  void preload?.catch(() => {});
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
      // If access() was denied, only a fresh signed read can verify the credentials.
      initialInstruments = access ? await cached : undefined;
      if (!initialInstruments) {
        initialInstruments = await preload ?? await api.instruments();
        await cache.write(initialInstruments);
      }
    } catch (error) {
      if (!(error instanceof BitgetError && error.code === "40014")) throw error;
      // A denial alone does not authenticate a key. A successful signed account read does.
      if (!access) await api.verifyClassicAccount();
      await cache.clear();
      warning = access?.trade
        ? "品种规格读取受限，手数步长和价格精度由 Bitget 在提交时校验。"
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
