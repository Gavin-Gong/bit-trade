import { minutes } from "../../cfd/model";
import type { Candle, CfdApi, Instrument, Ticker } from "../../cfd/model";

const samples = [
  { symbol: "XAUUSD", bid1: "2620.50", ask1: "2620.60", contractSize: "100", digits: "2" },
  { symbol: "XAGUSD", bid1: "30.425", ask1: "30.445", contractSize: "5000", digits: "3" },
  { symbol: "NAS100", bid1: "20842.50", ask1: "20844.00", contractSize: "1", digits: "2" },
  { symbol: "US500", bid1: "5998.25", ask1: "5998.75", contractSize: "1", digits: "2" },
  { symbol: "EURUSD", bid1: "1.08512", ask1: "1.08524", contractSize: "100000", digits: "5" },
  { symbol: "GBPUSD", bid1: "1.26740", ask1: "1.26755", contractSize: "100000", digits: "5" },
  { symbol: "USDJPY", bid1: "153.420", ask1: "153.435", contractSize: "100000", digits: "3" },
  { symbol: "USOIL", bid1: "76.54", ask1: "76.57", contractSize: "1000", digits: "2" },
  { symbol: "UKOIL", bid1: "79.82", ask1: "79.86", contractSize: "1000", digits: "2" },
  { symbol: "Wheat", bid1: "550.00", ask1: "550.25", contractSize: "5000", digits: "2" },
];
const instruments: Instrument[] = samples.map(s => ({ ...s, symbolCategory: s.symbol,
  enable: "2", minVolume: "0.01", stepVolume: "0.01", maxVolume: "100", stopLevel: "10",
  tickSize: s.digits === "5" ? "0.00001" : s.digits === "3" ? "0.001" : "0.01" }));

export const funds = { currency: "USD", balance: "10000", equity: "10000", marginUsed: "0", marginFree: "10000", pnl: "0" };
export const holding = { symbol: "XAUUSD", side: "buy" as const, qty: "0.30", openPrice: "2620.60", positionId: "position-1", unrealizedPnl: "-3", totalProfit: "-3" };
export const pendingOrder = { symbol: "XAUUSD", side: "buy" as const, qty: "0.30", price: "2600.00", orderType: "limit" as const, orderId: "order-1", trxId: "T1001" };

export function venueFixture(): CfdApi {
  return {
    instruments: async () => instruments,
    tickers: async symbol => samples.filter(s => !symbol || s.symbol === symbol).map((s): Ticker => ({
      ...s, quoteTime: String(Date.now()), highPrice: s.ask1, lowPrice: s.bid1, bidOpenPriceChange: "0", askOpenPriceChange: "0",
    })),
    candles: async (symbol, interval, _side, endTime) => {
      const step = minutes[interval] * 60000, end = Math.floor((endTime ?? Date.now()) / step) * step;
      const price = samples.find(s => s.symbol === symbol)!.ask1;
      return Array.from({ length: 100 }, (_, i): Candle => [String(end - (99 - i) * step), price, price, price, price]);
    },
    funds: async () => funds,
    orders: async () => [], positions: async () => [], history: async () => [], closedTrades: async () => ({ trades: [] }),
    place: async () => ({ trxId: "T1001" }), modify: async order => ({ orderId: order.orderId }), cancel: async () => null, close: async () => null,
  };
}
