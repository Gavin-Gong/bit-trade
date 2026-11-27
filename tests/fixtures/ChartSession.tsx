import { mount } from "nsh";
import { CfdSession } from "../../cfd/session";
import { TradingApp } from "../../ui/TradingApp";
import { holding, venueFixture } from "./venue";

function ChartSession() {
  const session = new CfdSession({ ...venueFixture(), positions: async () => [holding] });
  return <TradingApp initialSession={session} pollIntervalMs={0} />;
}

mount(ChartSession);
