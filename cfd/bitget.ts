import { createHmac } from "crypto";
import { BitgetError, checkHistory } from "./model";
import type { Candle, CfdApi, Credentials, Funds, HistoricalOrder, Instrument, Order, Position, Ticker } from "./model";

export function signature(secret: string, timestamp: string, method: string, path: string, body = "") {
  return createHmac("sha256", secret).update(timestamp + method + path + body).digest("base64");
}
const messages: Record<string, string> = {
  "40006": "API Key 无效", "40009": "API 签名错误", "40012": "API 口令错误", "40036": "API 口令错误",
  "40005": "请求时间戳无效", "40008": "请求时间已过期，请校准系统时钟", "40014": "API 权限不足",
  "25620": "账户权限不足", "403": "账户或网络访问受限", "429": "请求过于频繁，请稍后刷新",
};
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Bitget 响应格式无效");
  return value as Record<string, unknown>;
}
function row<T>(value: unknown, keys: string[]): T {
  const result = record(value);
  if (!keys.every(key => typeof result[key] === "string")) throw new Error("Bitget 响应缺少所需字段");
  return result as T;
}
function rows<T>(value: unknown, keys: string[]): T[] {
  if (!Array.isArray(value)) throw new Error("Bitget 列表格式无效");
  return value.map(item => row<T>(item, keys));
}
export function parseInstruments(value: unknown) {
  return rows<Instrument>(value, ["symbol", "enable", "digits", "minVolume", "maxVolume", "stepVolume", "tickSize", "stopLevel", "symbolCategory", "contractSize"]);
}
const orderKeys = ["orderId", "symbol", "orderType", "side", "qty", "price"];
export function liveApi(credentials: Credentials, send: typeof fetch = fetch) {
  if (![credentials.apiKey, credentials.secret, credentials.passphrase].every(v => typeof v === "string" && v.length > 0)) throw new Error("请填写 API Key、Secret 和口令");
  let reportedAccess: string | undefined;
  const next = new Map<string, number>();
  const reads = new Map<string, Promise<unknown>>();
  async function request(endpoint: string, query: Record<string, string | number | undefined> = {}, data?: object) {
    const params = Object.entries(query).filter(([,v]) => v !== undefined).sort(([a], [b]) => a < b ? -1 : 1)
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`).join("&");
    const route = endpoint.startsWith("/api/") ? endpoint : "/api/v3/cfd/" + endpoint;
    const path = route + (params ? "?" + params : "");
    const method = data ? "POST" : "GET", body = data ? JSON.stringify(data) : "";
    const active = reads.get(path);
    if (!data && active) return active;
    async function perform() {
      const now = Date.now(), at = Math.max(now, next.get(endpoint) ?? 0);
      next.set(endpoint, at + (["account/fund-detail", "account/financial-records", "trade/place-order", "trade/cancel-order"].includes(endpoint) ? 1000 : 100));
      if (at > now) await new Promise(resolve => setTimeout(resolve, at - now));
      const stamp = String(Date.now());
      const response = await send("https://api.bitget.com" + path, {
        method, body: data ? body : undefined, redirect: "error", signal: AbortSignal.timeout(12_000),
        headers: { "Content-Type": "application/json", "ACCESS-KEY": credentials.apiKey,
          "ACCESS-TIMESTAMP": stamp, "ACCESS-PASSPHRASE": credentials.passphrase,
          "ACCESS-SIGN": signature(credentials.secret, stamp, method, path, body) },
      });
      if (response.status >= 500 || response.status === 408) throw new BitgetError(String(response.status), "交易所暂时未能确认请求", true);
      if (response.status === 429) throw new BitgetError("429", messages["429"]);
      // Bitget sends ledger IDs as JSON integers that can exceed JS safe integer precision.
      const envelope = record(endpoint === "account/financial-records"
        ? JSON.parse((await response.text()).replace(/("(?:[^"\\]|\\.)*")(\s*:\s*)(\d+)(?=\s*[,}])/g,
          (match, key, separator, digits) => key === '"id"' || key === '"orderId"' ? key + separator + '"' + digits + '"' : match))
        : await response.json());
      if (typeof envelope.code !== "string") throw new Error("Bitget 响应缺少状态码");
      if (!response.ok || envelope.code !== "00000") {
        const code = envelope.code === "00000" ? String(response.status) : envelope.code;
        let detail = messages[code] ?? `Bitget 返回错误 ${code}`;
        if (code === "40014") {
          detail = `Bitget 拒绝访问 ${route}`;
          if (endpoint === "account/fund-detail") {
            if (typeof envelope.msg === "string" && /need UTA manage read or UTA manage write permissions/i.test(envelope.msg)) {
              detail = "Bitget 要求 UTA 账户管理读取或读写权限";
            }
            const context = reportedAccess ? `\nBitget 返回的 Key 权限：${reportedAccess}` : "";
            throw new BitgetError(code, `${detail} (${code})${context}`);
          }
        }
        const unknownOutcome = data !== undefined && !(code in messages || code === "40017" || response.status === 401 || response.status === 403);
        throw new BitgetError(code, `${detail} (${code})`, unknownOutcome);
      }
      return envelope.data;
    }
    const promise = perform();
    if (data) return promise;
    reads.set(path, promise);
    try { return await promise; } finally { reads.delete(path); }
  }
  return {
    async verifyClassicAccount() {
      const info = record(await request("/api/v2/spot/account/info"));
      if (typeof info.userId !== "string" || !info.userId.trim()) throw new Error("Bitget 未返回经典账户 UID，无法验证凭证");
    },
    async access() {
      const info = record(await request("/api/v3/account/info"));
      const permissions = info.permissions;
      if (!Array.isArray(permissions) || !permissions.every(p => typeof p === "string") ||
          typeof info.permType !== "string" || !["readonly", "read-only", "read_and_write", "read-and-write"].includes(info.permType)) {
        throw new Error("无法识别 Bitget 返回的 API 权限，请重新验证");
      }
      reportedAccess = [info.permType, ...permissions].join(" · ");
      const market = permissions.includes("uta_trade");
      return { market, trade: market && (info.permType === "read-and-write" || info.permType === "read_and_write") };
    },
    instruments: async () => parseInstruments(await request("account/instruments")),
    tickers: async symbol => rows<Ticker>(await request("market/tickers", { symbol }), ["symbol", "quoteTime", "ask1", "bid1", "highPrice", "lowPrice", "askOpenPriceChange", "bidOpenPriceChange"]),
    async candles(symbol, interval, side, endTime?: number) {
      const data = await request("market/history-candlestick", { symbol, interval, side, endTime, limit: 100 });
      if (!Array.isArray(data) || !data.every(c => Array.isArray(c) && c.length === 5 && c.every(v => typeof v === "string"))) throw new Error("K 线响应格式无效");
      return (data as Candle[]).sort((a,b) => Number(a[0]) - Number(b[0]));
    },
    funds: async () => row<Funds>(await request("account/fund-detail"), ["currency", "balance", "equity", "marginFree", "marginUsed", "pnl"]),
    positions: async () => rows<Position>(await request("trade/current-positions"), ["positionId", "symbol", "side", "qty", "openPrice", "unrealizedPnl", "totalProfit"]),
    orders: async symbol => rows<Order>(await request("trade/unfilled-order", { symbol }), [...orderKeys, "trxId"]),
    history: async (symbol, query = {}) => rows<HistoricalOrder>(record(await request("trade/history-order", { symbol, ...checkHistory(query, Date.now()) })).list, [...orderKeys, "status", "cumExecQty"]),
    async closedTrades(startTime, endTime, cursor?: string) {
      const limit = 50;
      const response = await request("account/financial-records", { startTime, endTime, cursor, limit });
      const page = Array.isArray(response) ? undefined : record(response);
      const data = page ? page.list : response;
      if (!Array.isArray(data)) throw new Error("资金流水格式无效");
      const trades = data.map(record).filter(r => r.symbol && Number(r.closePrice) > 0 && Number(r.qty) > 0).map(r => {
        if (r.balanceChange == null || !Number.isFinite(Number(r.balanceChange)) || r.orderId == null || r.id == null) {
          throw new Error("平仓流水缺少结算信息");
        }
        return { id: String(r.id), orderId: String(r.orderId), symbol: String(r.symbol), qty: String(r.qty),
          openPrice: String(r.openPrice), closePrice: String(r.closePrice), time: Number(r.ts), netPnl: String(r.balanceChange) };
      });
      const last = data[data.length - 1];
      const nextCursor = page
        ? (typeof page.cursor === "string" && page.cursor && data.length ? page.cursor : undefined)
        : (data.length === limit && last?.id != null ? String(last.id) : undefined);
      return { trades, nextCursor: nextCursor !== cursor ? nextCursor : undefined };
    },
    place: async order => row<{trxId: string}>(await request("trade/place-order", {}, order), ["trxId"]),
    async cancel(orderId) { await request("trade/cancel-order", {}, { orderId }); return null; },
    async close(positionId, qty) { await request("trade/close-positions", {}, { positionId, qty }); return null; },
  } satisfies CfdApi & {
    access(): Promise<{ market: boolean; trade: boolean }>;
    verifyClassicAccount(): Promise<void>;
  };
}
