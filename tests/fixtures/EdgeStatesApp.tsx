import { mount } from "nsh";
import { demoApi } from "../../cfd/demo";
import { BitgetError } from "../../cfd/model";
import { CfdSession } from "../../cfd/session";
import { TradingApp } from "../../ui/TradingApp";

function EdgeStatesApp() {
  const base = demoApi();
  let shouldTimeoutNextPlace = true;

  const api = {
    ...base,
    async instruments() {
      const list = await base.instruments();
      return list.map((item) =>
        item.symbol === "USOIL" ? { ...item, enable: "1" } : item,
      );
    },
    async tickers(symbol?: string) {
      const list = await base.tickers(symbol);
      return list.map((t) =>
        t.symbol === "EURUSD" ? { ...t, quoteTime: "1000" } : t,
      );
    },
    async candles(symbol: string, interval: "1m" | "15m" | "1h" | "4h" | "1d", side: "buy" | "sell") {
      if (symbol === "XAUUSD") {
        await new Promise((r) => setTimeout(r, 60));
      }
      return base.candles(symbol, interval, side);
    },
    async place(input: Parameters<typeof base.place>[0]) {
      if (shouldTimeoutNextPlace) {
        shouldTimeoutNextPlace = false;
        throw new BitgetError("25001", "网关超时", true);
      }
      return base.place(input);
    },
  };

  const session = new CfdSession(api);

  return <TradingApp initialSession={session} initialMode="demo" pollIntervalMs={0} />;
}

mount(EdgeStatesApp);
