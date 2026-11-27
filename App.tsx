import { batch, mount, signal, Storage, View } from "nsh";
import { paperAccount } from "./cfd";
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

  function switchToPaper() {
    const current = account();
    if (current) {
      void Storage.setItem("lastCredentialProfile", "demo-from-live").catch(() => {});
      enter(paperAccount(current));
    }
  }

  return (
    <View class="flex-1 bg-background">
      <Each of={account() ? [account()!] : []}>
        {(current) => <TradingApp initialSession={current().session} initialMode={current().mode}
          market={current().market} quoteWatchlist={current().quoteWatchlist} initialInstruments={current().initialInstruments} warning={warning()} onSettings={() => settings.set(true)} />}
      </Each>
      <If when={settings()}>
        <AccountDialog open={settings} onConnect={enter}
          onClose={account() ? () => settings.set(false) : undefined}
          onSwitchDemo={account()?.mode === "live" ? switchToPaper : undefined} />
      </If>
    </View>
  );
}

mount(App);
