import { mount, signal, Storage } from "nsh";
import { setLocale } from "nsh/i18n";
import { decimal, minutes, units } from "../../cfd/model";
import type { Candle, Position } from "../../cfd/model";
import { CfdSession } from "../../cfd/session";
import { TradingApp } from "../../ui/TradingApp";
import { holding, venueFixture } from "./venue";

function ChartSession() {
  const ready = signal(false);
  void Storage.getItem("chartTestLocale").then(value => {
    setLocale(value ?? "zh-CN");
    ready.set(true);
  });
  const base = venueFixture();
  let currentPositions: Position[] = [{ ...holding }];

  const session = new CfdSession({
    ...base,
    candles: async (symbol, interval, _side, endTime) => {
      const step = minutes[interval] * 60000;
      const end = Math.floor((endTime ?? Date.now()) / step) * step;
      const [ticker] = await base.tickers(symbol);
      const mid = Number(ticker?.ask1 ?? "2620.60");
      const digits = ticker?.ask1.split(".")[1]?.length ?? 2;
      const amp = Math.max(mid * 0.0022, 0.01);
      return Array.from({ length: 100 }, (_, i): Candle => {
        const ts = end - (99 - i) * step;
        const phase = ts / step;
        const o = mid + Math.sin(phase * 0.28) * amp + Math.cos(phase * 0.11) * amp * 0.45;
        const c = mid + Math.sin((phase + 0.7) * 0.28) * amp + Math.cos((phase + 0.7) * 0.11) * amp * 0.45;
        const wick = amp * (0.18 + (Math.abs(Math.sin(phase * 1.3)) * 0.22));
        const hi = Math.max(o, c) + wick;
        const lo = Math.min(o, c) - wick;
        return [String(ts), o.toFixed(digits), hi.toFixed(digits), lo.toFixed(digits), c.toFixed(digits)];
      });
    },
    positions: async () => currentPositions.map(p => ({ ...p })),
    modify: async (order) => {
      currentPositions = currentPositions.map(p =>
        p.positionId === order.orderId
          ? {
              ...p,
              ...(order.takeProfit !== undefined ? { takeProfit: order.takeProfit } : {}),
              ...(order.stopLoss !== undefined ? { stopLoss: order.stopLoss } : {}),
            }
          : p
      );
      return { orderId: order.orderId };
    },
    close: async (positionId, qty) => {
      currentPositions = currentPositions.flatMap(p => {
        if (p.positionId !== positionId) return [p];
        const rem = units(p.qty) - units(qty);
        return rem > 0n ? [{ ...p, qty: decimal(rem) }] : [];
      });
      return null;
    },
  });
  return <If when={ready()}><TradingApp initialSession={session} pollIntervalMs={0} /></If>;
}

mount(ChartSession);
