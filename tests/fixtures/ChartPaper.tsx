import { mount, signal } from "nsh";
import { demoApi } from "../../cfd/demo";
import { CfdSession } from "../../cfd/session";
import { TradingApp } from "../../ui/TradingApp";

// Offline fixture. Two actual paper executions and a cancelled limit order.
function ChartPaper() {
  const ready = signal(false), api = demoApi();
  const session = new CfdSession(api);
  async function seed() {
    await session.place({ symbol: "XAUUSD", side: "buy", orderType: "market", qty: "0.30" });
    await session.close((await session.positions())[0].positionId, "0.10");
    const pending = await session.place({ symbol: "XAUUSD", side: "buy", orderType: "limit", qty: "0.01", price: "2500.00" });
    await session.cancel("XAUUSD", pending.orderId!);
    ready.set(true);
  }
  void seed();
  return <If when={ready()}><TradingApp initialSession={session} initialMode="demo" pollIntervalMs={0} /></If>;
}

mount(ChartPaper);
