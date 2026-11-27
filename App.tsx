import { batch, mount, signal, View } from "nsh";
import type { ConnectedAccount } from "./cfd";
import { createAppSettings } from "./ui/settings";
import type { SettingsTab } from "./ui/settings";
import { SettingsDialog } from "./ui/SettingsDialog";
import { StartupIndicator } from "./ui/StartupIndicator";
import { TradingApp } from "./ui/TradingApp";

function App() {
  const account = signal<ConnectedAccount | null>(null);
  const settingsOpen = signal(false);
  const settingsTab = signal<SettingsTab>("trading");
  const warning = signal<string | undefined>(undefined);
  const appSettings = createAppSettings();

  function openSettings(tab?: SettingsTab) {
    batch(() => {
      if (tab) settingsTab.set(tab);
      settingsOpen.set(true);
    });
  }

  function enter(next: ConnectedAccount, message?: string) {
    batch(() => {
      const wasDisconnected = account() === null;
      warning.set([next.warning, message].filter(Boolean).join(" ") || undefined);
      account.set(next);
      settingsOpen.set(false);
      if (wasDisconnected) settingsTab.set("trading");
    });
  }

  return (
    <View class="flex-1 bg-background">
      <Each of={account() ? [account()!] : []}>
        {(current) => (
          <TradingApp
            initialSession={current().session}
            quoteWatchlist={current().quoteWatchlist}
            initialInstruments={current().initialInstruments}
            warning={warning()}
            settings={appSettings}
            onSettings={openSettings}
          />
        )}
      </Each>
      <If when={!account() && !settingsOpen()}>
        <StartupIndicator />
      </If>
      <SettingsDialog
        open={settingsOpen}
        connected={() => account() !== null}
        activeTab={settingsTab}
        onTabChange={(tab) => settingsTab.set(tab)}
        settings={appSettings}
        onConnect={enter}
        onSetupRequired={() => openSettings("bitget")}
        onClose={account() ? () => settingsOpen.set(false) : undefined}
      />
    </View>
  );
}

mount(App);
