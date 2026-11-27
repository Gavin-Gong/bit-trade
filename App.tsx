import { batch, mount, signal, View } from "nsh";
import type { ConnectedAccount } from "./cfd";
import { AccountDialog } from "./ui/AccountDialog";
import { TradingApp } from "./ui/TradingApp";

function App() {
  const account = signal<ConnectedAccount | null>(null);
  const settings = signal(true);
  const warning = signal<string | undefined>(undefined);

  function enter(next: ConnectedAccount, message?: string) {
    batch(() => {
      warning.set([next.warning, message].filter(Boolean).join(" ") || undefined);
      account.set(next);
      settings.set(false);
    });
  }

  return (
    <View class="flex-1 bg-background">
      <Each of={account() ? [account()!] : []}>
        {(current) => <TradingApp initialSession={current().session} initialMode={current().mode}
          market={current().market} quoteWatchlist={current().quoteWatchlist} initialInstruments={current().initialInstruments} warning={warning()} onSettings={() => settings.set(true)} />}
      </Each>
      <AccountDialog open={settings} onConnect={enter}
        onClose={account() ? () => settings.set(false) : undefined} />
    </View>
  );
}

mount(App);
