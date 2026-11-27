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
      warning.set(message);
      account.set(next);
      settings.set(false);
    });
  }

  function switchToPaper() {
    const current = account();
    if (current) enter({ ...current, mode: "demo", session: current.paperSession() });
  }

  return (
    <View class="flex-1 bg-background">
      <Each of={account() ? [account()!] : []}>
        {(current) => <TradingApp initialSession={current().session} initialMode={current().mode}
          market={current().market} warning={warning()} onSettings={() => settings.set(true)} />}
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
