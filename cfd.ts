import { accountFingerprint, instrumentCache } from "./cfd/instrumentCache";
import { liveApi } from "./cfd/bitget";
import { BitgetError } from "./cfd/model";
import type { Credentials, Instrument } from "./cfd/model";
import { CfdSession } from "./cfd/session";

export { accountFingerprint } from "./cfd/instrumentCache";
export * from "./cfd/model";
export * from "./cfd/session";
export { developmentCredentials, loadCredentials, saveCredentials, forgetCredentials } from "./cfd/credentials";

// Reconnecting in the same app can overlap an earlier session's in-flight submission.
const accountGates = new Map<string, { busy: boolean }>();
export function createLiveSession(credentials: Credentials, api = liveApi({ ...credentials })) {
  const key = accountFingerprint(credentials);
  const gate = accountGates.get(key) ?? { busy: false };
  accountGates.set(key, gate);
  return new CfdSession(api, gate);
}

export interface ConnectedAccount {
  session: CfdSession;
  initialInstruments?: Instrument[];
  quoteWatchlist?: boolean;
  warning?: string;
}

export async function connectAccount(credentials: Credentials, options: { restore?: boolean } = {}): Promise<ConnectedAccount> {
  const api = liveApi(credentials);
  const cache = instrumentCache(credentials);
  const cached = options.restore ? cache.read() : Promise.resolve(undefined);
  const restored = options.restore ? cached.then(list => list ?? api.instruments()) : undefined;
  void restored?.catch(() => {});
  const access = await api.access();
  if (!access.trade) throw new Error("实盘账户需要 UTA 交易读写权限");
  let initialInstruments: Instrument[] | undefined;
  try {
    initialInstruments = await (restored ?? api.instruments());
    if (!await cached) await cache.write(initialInstruments);
  } catch (error) {
    if (!(error instanceof BitgetError && error.code === "40014")) throw error;
    await cache.clear();
  }
  return {
    session: createLiveSession(credentials, api), initialInstruments,
    quoteWatchlist: initialInstruments === undefined,
    warning: initialInstruments === undefined ? "品种规格读取受限，手数步长和价格精度由 Bitget 在提交时校验。" : undefined,
  };
}
