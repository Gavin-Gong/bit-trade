import { setLocale, t as translate } from "nsh/i18n";
import { appInfo, batch, colorScheme, Scroll, signal, Storage, Text, View } from "nsh";
import { Dialog, Input, Radio, RadioGroup, Switch } from "nsh/base";
import { accountFingerprint, connectAccount, developmentCredentials, forgetCredentials, loadCredentials, saveCredentials } from "../cfd";
import type { ConnectedAccount, Credentials } from "../cfd";
import { AppLogo, LucideIcon } from "./Icons";
import type { IconName } from "./Icons";
import {
  APPEARANCE_MODES,
  countVisiblePanels,
  isDefaultPanels,
  REFRESH_INTERVAL_OPTIONS,
  THEME_PRESETS,
} from "./settings";
import type { AppearanceMode, AppSettings, MarketPanelKey, SettingsTab } from "./settings";

export interface SettingsDialogProps {
  open: () => boolean;
  connected: () => boolean;
  activeTab: () => SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  settings: AppSettings;
  onSetupRequired: () => void;
  onClose?: () => void;
  onConnect: (account: ConnectedAccount, warning?: string) => void;
}

const LANGUAGES = ["system", "zh-Hans", "en"] as const;
type Language = typeof LANGUAGES[number];

const NAV_ITEMS: { id: SettingsTab; icon: IconName; labelKey: string; descKey: string }[] = [
  { id: "trading", icon: "shield-check", labelKey: "settings.tabTrading", descKey: "settings.tabTradingDesc" },
  { id: "market", icon: "layout-dashboard", labelKey: "settings.tabMarket", descKey: "settings.tabMarketDesc" },
  { id: "appearance", icon: "palette", labelKey: "settings.tabAppearance", descKey: "settings.tabAppearanceDesc" },
  { id: "bitget", icon: "key-round", labelKey: "settings.tabBitget", descKey: "settings.tabBitgetDesc" },
];

const PANEL_ITEMS: { key: MarketPanelKey; labelKey: string }[] = [
  { key: "list", labelKey: "settings.panelList" },
  { key: "chart", labelKey: "settings.panelChart" },
  { key: "order", labelKey: "settings.panelOrder" },
  { key: "positions", labelKey: "settings.panelPositions" },
];

const APPEARANCE_META: Record<AppearanceMode, { icon: IconName; labelKey: string }> = {
  system: { icon: "monitor", labelKey: "settings.modeSystem" },
  light: { icon: "sun", labelKey: "settings.modeLight" },
  dark: { icon: "moon", labelKey: "settings.modeDark" },
};

const SWITCH_TRACK = "w-[34px] h-[20px] rounded-full p-[3px] bg-muted-foreground/30 checked:bg-primary disabled:opacity-40 transition-colors";
const SWITCH_THUMB = "w-[14px] h-[14px] rounded-full bg-white checked:bg-primary-foreground checked:translate-x-[14px] transition-transform";

export function SettingsDialog(props: SettingsDialogProps) {
  const language = signal<Language>("system");
  const devCredentials = appInfo().development ? developmentCredentials() : null;
  const apiKey = signal(devCredentials?.apiKey ?? "");
  const secret = signal(devCredentials?.secret ?? "");
  const passphrase = signal(devCredentials?.passphrase ?? "");
  let savedCredentials: Credentials | null = null;
  const saveToKeychain = signal(!devCredentials);
  const busy = signal(false);
  const status = signal<{ tone: "info" | "ok" | "error"; text: string } | null>(null);

  function applyLanguage(next: Language) {
    language.set(next);
    setLocale(next === "system" ? null : next);
  }

  async function chooseLanguage(next: Language) {
    applyLanguage(next);
    status.set(null);
    try {
      await Storage.setItem("language", next);
    } catch {
      status.set({ tone: "error", text: translate("language.saveFailed") });
    }
  }

  async function readSavedCredentials() {
    const stored = await loadCredentials();
    savedCredentials = stored;
    if (stored) batch(() => {
      apiKey.set(stored.apiKey);
      secret.set(stored.secret);
      passphrase.set(stored.passphrase);
    });
    return stored;
  }

  async function handleLoadKeychain() {
    busy.set(true);
    try {
      const stored = await readSavedCredentials();
      status.set(stored ? { tone: "ok", text: translate("connection.loaded") } : { tone: "info", text: translate("connection.noCredentials") });
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : translate("keychain.readFailed") });
    } finally {
      busy.set(false);
    }
  }

  async function restoreConnection() {
    busy.set(true);
    try {
      await props.settings.load();
      const storedLanguage = await Storage.getItem("language").catch(() => null);
      if (storedLanguage === "zh-Hans" || storedLanguage === "en") applyLanguage(storedLanguage);
      const choice = await Storage.getItem("lastConnection");
      const [mode, fingerprint] = choice?.split(":") ?? [];
      if (mode === "live" && fingerprint && /^[0-9a-f]{64}$/.test(fingerprint) &&
          (!devCredentials || fingerprint === accountFingerprint(devCredentials))) {
        const stored = devCredentials ?? await readSavedCredentials();
        if (!stored || accountFingerprint(stored) !== fingerprint) throw new Error(translate("connection.changed"));
        const account = await connectAccount(stored, { restore: true });
        saveToKeychain.set(true);
        props.onConnect(account);
        return;
      }
      if (choice) saveToKeychain.set(false);
      else if (!appInfo().development && await readSavedCredentials()) {
        status.set({ tone: "ok", text: translate("connection.loaded") });
      }
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : translate("connection.restoreFailed") });
    } finally {
      busy.set(false);
    }
    props.onSetupRequired();
  }
  void restoreConnection();

  async function handleForgetKeychain() {
    busy.set(true);
    status.set(null);
    try {
      await Storage.setItem("lastConnection", "live:manual");
      await forgetCredentials();
      savedCredentials = null;
      apiKey.set("");
      secret.set("");
      passphrase.set("");
      status.set({ tone: "info", text: translate("keychain.removed") });
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : translate("keychain.removeFailed") });
    } finally {
      busy.set(false);
    }
  }

  async function handleConnect() {
    const creds: Credentials = {
      apiKey: apiKey().trim(),
      secret: secret().trim(),
      passphrase: passphrase().trim(),
    };
    if (!creds.apiKey || !creds.secret || !creds.passphrase) {
      status.set({ tone: "error", text: translate("connection.required") });
      return;
    }
    busy.set(true);
    status.set(null);
    try {
      const account = await connectAccount(creds);
      let warning: string | undefined;
      const alreadySaved = savedCredentials?.apiKey === creds.apiKey &&
        savedCredentials.secret === creds.secret && savedCredentials.passphrase === creds.passphrase;
      if (saveToKeychain() && !alreadySaved) {
        try {
          await saveCredentials(creds);
          savedCredentials = creds;
        } catch { warning = translate("keychain.saveFailed"); }
      }
      const resume = saveToKeychain() && !warning ? accountFingerprint(creds) : "manual";
      await Storage.setItem("lastConnection", `live:${resume}`);
      props.onConnect(account, warning);
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : translate("connection.failed") });
    } finally {
      busy.set(false);
    }
  }

  const languagePicker = () => (
    <RadioGroup accessibilityLabel={translate("language.label")} class="flex-row gap-1 rounded-md bg-secondary p-0.5">
      {LANGUAGES.map((option) => (
        <Radio
          testID={`language-${option}`}
          checked={language() === option}
          disabled={busy()}
          onChange={() => { void chooseLanguage(option); }}
          class="px-2.5 py-1 rounded-[5px] cursor-pointer checked:bg-background"
        >
          <Text class="text-[11px] font-medium text-foreground">
            {option === "system" ? translate("language.system") : option === "en" ? "English" : "简体中文"}
          </Text>
        </Radio>
      ))}
    </RadioGroup>
  );

  const bitgetAuthForm = () => (
    <View class="gap-3">
      <If when={props.connected()}>
        <View class="flex-row items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
          <View class="w-2 h-2 rounded-full bg-emerald-500" />
          <Text class="text-[11px] font-medium text-emerald-500 flex-1">{translate("settings.bitgetAuthorized")}</Text>
        </View>
      </If>

      <View class="gap-2.5">
        <View class="gap-1">
          <Text class="text-[11px] font-medium text-foreground">API Key</Text>
          <Input
            testID="input-api-key"
            disabled={busy()}
            value={apiKey()}
            masked={true}
            onChange={(e) => apiKey.set(e.value)}
            placeholder={translate("connection.keyHint")}
            autoCapitalize="none"
            autoCorrect={false}
            class="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          />
        </View>

        <View class="gap-1">
          <Text class="text-[11px] font-medium text-foreground">Secret Key</Text>
          <Input
            testID="input-api-secret"
            disabled={busy()}
            value={secret()}
            onChange={(e) => secret.set(e.value)}
            placeholder={translate("connection.secretHint")}
            masked={true}
            autoCapitalize="none"
            autoCorrect={false}
            class="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          />
        </View>

        <View class="gap-1">
          <Text class="text-[11px] font-medium text-foreground">Passphrase</Text>
          <Input
            testID="input-api-passphrase"
            disabled={busy()}
            value={passphrase()}
            onChange={(e) => passphrase.set(e.value)}
            placeholder={translate("connection.passphraseHint")}
            masked={true}
            autoCapitalize="none"
            autoCorrect={false}
            class="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          />
        </View>

        <View class="flex-row items-center justify-between pt-0.5">
          <View
            testID="remember-credentials"
            role="checkbox"
            accessibilityState={{ checked: saveToKeychain(), disabled: busy() }}
            onPress={() => { if (!busy()) saveToKeychain.update((v) => !v); }}
            class="flex-row items-center gap-1.5 cursor-pointer"
          >
            <View
              class="w-3.5 h-3.5 rounded border items-center justify-center"
              classList={{
                "bg-primary border-primary": saveToKeychain(),
                "border-input bg-background": !saveToKeychain(),
              }}
            >
              <If when={saveToKeychain()}>
                <LucideIcon name="check" size={10} tone="primary-foreground" strokeWidth={3} />
              </If>
            </View>
            <Text class="text-[11px] text-muted-foreground">{translate("connection.remember")}</Text>
          </View>

          <View class="flex-row items-center gap-1">
            <View
              testID="keychain-load-btn"
              role="button"
              tooltip={translate("keychain.loadTip")}
              accessibilityLabel={translate("keychain.load")}
              onPress={() => { if (!busy()) void handleLoadKeychain(); }}
              class="w-7 h-7 rounded-md border border-border/80 bg-secondary/50 hover:bg-secondary items-center justify-center cursor-pointer"
            >
              <LucideIcon name="download" size={13} tone="foreground" />
            </View>
            <View
              testID="keychain-forget-btn"
              role="button"
              tooltip={translate("keychain.clearTip")}
              accessibilityLabel={translate("keychain.clear")}
              onPress={() => { if (!busy()) void handleForgetKeychain(); }}
              class="w-7 h-7 rounded-md border border-border/80 hover:bg-rose-500/15 items-center justify-center cursor-pointer"
            >
              <LucideIcon name="trash-2" size={13} tone="rose" />
            </View>
          </View>
        </View>
      </View>

      <If when={status()}>
        {(s) => (
          <View
            class="rounded-md px-2.5 py-1.5 border"
            classList={{
              "bg-emerald-500/10 border-emerald-500/30": s().tone === "ok",
              "bg-rose-500/10 border-rose-500/30": s().tone === "error",
              "bg-secondary/60 border-border": s().tone === "info",
            }}
          >
            <Text
              class="text-[11px]"
              classList={{
                "text-emerald-500": s().tone === "ok",
                "text-rose-500": s().tone === "error",
                "text-foreground": s().tone === "info",
              }}
            >
              {s().text}
            </Text>
          </View>
        )}
      </If>

      <View class="flex-row items-center justify-end gap-2 pt-2 border-t border-border">
        <View
          testID="connect-account-btn"
          role="button"
          accessibilityState={{ disabled: busy() }}
          onPress={() => { if (!busy()) void handleConnect(); }}
          class="px-3.5 py-1.5 rounded-md bg-primary hover:bg-primary/90 cursor-pointer"
          classList={{ "opacity-50": busy() }}
        >
          <Text class="text-xs font-semibold text-primary-foreground">
            {busy() ? translate("connection.wait") : translate("connection.verify")}
          </Text>
        </View>
      </View>
    </View>
  );

  const anyConfirmDisabled = () =>
    !props.settings.confirmOrder() ||
    !props.settings.confirmCancel() ||
    !props.settings.confirmClose() ||
    !props.settings.confirmProtection();

  const tradingTab = () => (
    <View testID="settings-pane-trading" class="gap-4">
      <View class="gap-2">
        <Text class="text-[11px] font-semibold text-muted-foreground">{translate("settings.confirmSection")}</Text>
        <View class="rounded-lg border border-border/80 bg-background/50 overflow-hidden">
          {([
            ["setting-confirm-order", "settings.confirmOrder", "settings.confirmOrderDesc", props.settings.confirmOrder, props.settings.setConfirmOrder],
            ["setting-confirm-cancel", "settings.confirmCancel", "settings.confirmCancelDesc", props.settings.confirmCancel, props.settings.setConfirmCancel],
            ["setting-confirm-close", "settings.confirmClose", "settings.confirmCloseDesc", props.settings.confirmClose, props.settings.setConfirmClose],
            ["setting-confirm-protection", "settings.confirmProtection", "settings.confirmProtectionDesc", props.settings.confirmProtection, props.settings.setConfirmProtection],
          ] as const).map(([id, titleKey, descKey, getter, setter], idx) => (
            <View
              class="flex-row items-center justify-between gap-3 px-3.5 py-2.5"
              classList={{ "border-b border-border/60": idx < 3 }}
            >
              <View class="flex-1 gap-0.5 min-w-0">
                <Text class="text-xs font-medium text-foreground">{translate(titleKey)}</Text>
                <Text class="text-[11px] text-muted-foreground">{translate(descKey)}</Text>
              </View>
              <Switch
                testID={id}
                checked={getter()}
                accessibilityLabel={translate(titleKey)}
                onChange={(e) => setter(e.checked)}
                class="cursor-pointer shrink-0"
                trackClass={SWITCH_TRACK}
                thumbClass={SWITCH_THUMB}
              />
            </View>
          ))}
        </View>
      </View>

      <If when={anyConfirmDisabled()}>
        <View testID="settings-confirm-warning" class="flex-row items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2">
          <View class="pt-0.5">
            <LucideIcon name="alert-triangle" size={13} tone="amber" />
          </View>
          <Text class="text-[11px] text-amber-500 flex-1">{translate("settings.confirmWarning")}</Text>
        </View>
      </If>
    </View>
  );

  const canDisablePanel = (key: MarketPanelKey) => {
    const current = props.settings.panels();
    return !current[key] || countVisiblePanels(current) > 1;
  };

  const togglePanel = (key: MarketPanelKey) => {
    const current = props.settings.panels();
    if (current[key] && countVisiblePanels(current) <= 1) return;
    props.settings.setPanelVisible(key, !current[key]);
  };

  const marketTab = () => {
    const p = () => props.settings.panels();
    const previewTile = (key: MarketPanelKey, shortKey: string, extraClass: string) => {
      const visible = () => p()[key];
      const locked = () => visible() && countVisiblePanels(p()) <= 1;
      return (
        <View
          testID={`preview-panel-${key}`}
          role="button"
          accessibilityLabel={translate(PANEL_ITEMS.find((i) => i.key === key)!.labelKey)}
          accessibilityState={{ selected: visible(), disabled: locked() }}
          onPress={() => togglePanel(key)}
          class={`rounded-md border items-center justify-center transition-colors ${extraClass}`}
          classList={{
            "bg-primary/15 border-primary/55": visible(),
            "bg-secondary/35 border-border/60 opacity-45": !visible(),
            "cursor-pointer": !locked(),
          }}
        >
          <Text
            class="text-[10px] font-semibold"
            classList={{
              "text-primary": visible(),
              "text-muted-foreground": !visible(),
            }}
          >
            {translate(shortKey)}
          </Text>
        </View>
      );
    };

    return (
      <View testID="settings-pane-market" class="gap-5">
        {/* Quote Refresh Frequency */}
        <View class="gap-2">
          <View class="gap-0.5">
            <Text class="text-xs font-semibold text-foreground">{translate("settings.refreshSection")}</Text>
            <Text class="text-[11px] text-muted-foreground">{translate("settings.refreshDesc")}</Text>
          </View>
          <RadioGroup
            accessibilityLabel={translate("settings.refreshSection")}
            class="flex-row flex-wrap gap-1 rounded-lg bg-secondary/70 p-1"
          >
            {REFRESH_INTERVAL_OPTIONS.map((opt) => {
              const active = () => props.settings.quoteRefreshMs() === opt.ms;
              return (
                <Radio
                  testID={`setting-refresh-${opt.ms}`}
                  checked={active()}
                  onChange={() => props.settings.setQuoteRefreshMs(opt.ms)}
                  class="flex-1 min-w-[46px] py-1.5 px-2 rounded-md items-center justify-center cursor-pointer checked:bg-background transition-colors"
                >
                  <Text
                    class="text-[11px] font-semibold"
                    style={{ fontVariant: ["tabular-nums"] }}
                    classList={{
                      "text-foreground": active(),
                      "text-muted-foreground": !active(),
                    }}
                  >
                    {opt.labelKey ? translate(opt.labelKey) : opt.text}
                  </Text>
                </Radio>
              );
            })}
          </RadioGroup>
        </View>

        {/* Market Workspace Panels */}
        <View class="gap-2.5">
          <View class="flex-row items-center justify-between gap-2">
            <View class="gap-0.5 flex-1">
              <Text class="text-xs font-semibold text-foreground">{translate("settings.panelsSection")}</Text>
              <Text class="text-[11px] text-muted-foreground">{translate("settings.panelsDesc")}</Text>
            </View>
            <If when={!isDefaultPanels(p())}>
              <View
                testID="reset-panels-btn"
                role="button"
                onPress={() => props.settings.resetPanels()}
                class="flex-row items-center gap-1 px-2 py-1 rounded-md border border-border bg-secondary/60 hover:bg-secondary cursor-pointer"
              >
                <LucideIcon name="rotate-ccw" size={11} tone="foreground" />
                <Text class="text-[11px] font-medium text-foreground">{translate("settings.panelsReset")}</Text>
              </View>
            </If>
          </View>

          {/* Interactive Miniature Workspace Layout Preview */}
          <View class="h-[108px] rounded-lg border border-border/80 bg-background/70 p-2 flex-row gap-1.5">
            {previewTile("list", "settings.panelListShort", "w-[22%] h-full")}
            <View class="flex-1 gap-1.5 h-full">
              {previewTile("chart", "settings.panelChartShort", "flex-1 w-full")}
              {previewTile("positions", "settings.panelPositionsShort", "h-[30px] w-full")}
            </View>
            {previewTile("order", "settings.panelOrderShort", "w-[25%] h-full")}
          </View>

          {/* 4 Panel Switches */}
          <View class="rounded-lg border border-border/80 bg-background/50 overflow-hidden">
            {PANEL_ITEMS.map((item, idx) => {
              const checked = () => p()[item.key];
              const disabled = () => !canDisablePanel(item.key);
              return (
                <View
                  class="flex-row items-center justify-between px-3.5 py-2"
                  classList={{ "border-b border-border/60": idx < PANEL_ITEMS.length - 1 }}
                >
                  <Text class="text-xs font-medium text-foreground">{translate(item.labelKey)}</Text>
                  <Switch
                    testID={`setting-panel-${item.key}`}
                    checked={checked()}
                    disabled={disabled()}
                    accessibilityLabel={translate(item.labelKey)}
                    onChange={(e) => props.settings.setPanelVisible(item.key, e.checked)}
                    class="cursor-pointer"
                    trackClass={SWITCH_TRACK}
                    thumbClass={SWITCH_THUMB}
                  />
                </View>
              );
            })}
          </View>
        </View>
      </View>
    );
  };

  const appearanceTab = () => {
    const isDark = () => colorScheme() === "dark";
    return (
      <View testID="settings-pane-appearance" class="gap-5">
        {/* Light / Dark / System Mode */}
        <View class="gap-2">
          <Text class="text-xs font-semibold text-foreground">{translate("settings.appearanceSection")}</Text>
          <RadioGroup
            accessibilityLabel={translate("settings.appearanceSection")}
            class="flex-row gap-2"
          >
            {APPEARANCE_MODES.map((mode) => {
              const active = () => props.settings.appearance() === mode;
              const meta = APPEARANCE_META[mode];
              return (
                <Radio
                  testID={`appearance-${mode}`}
                  checked={active()}
                  onChange={() => props.settings.setAppearance(mode)}
                  class="flex-1 flex-row items-center justify-center gap-2 py-2.5 px-3 rounded-lg border cursor-pointer transition-colors"
                  classList={{
                    "border-primary bg-primary/10": active(),
                    "border-border bg-background/50 hover:bg-secondary/50": !active(),
                  }}
                >
                  <LucideIcon name={meta.icon} size={14} tone={active() ? "primary" : "muted"} />
                  <Text
                    class="text-xs font-medium"
                    classList={{
                      "text-foreground": active(),
                      "text-muted-foreground": !active(),
                    }}
                  >
                    {translate(meta.labelKey)}
                  </Text>
                </Radio>
              );
            })}
          </RadioGroup>
        </View>

        {/* Color Theme Presets */}
        <View class="gap-2">
          <Text class="text-xs font-semibold text-foreground">{translate("settings.themeSection")}</Text>
          <RadioGroup
            accessibilityLabel={translate("settings.themeSection")}
            class="flex-row flex-wrap gap-2"
          >
            {THEME_PRESETS.map((preset) => {
              const active = () => props.settings.theme() === preset.id;
              const swatch = () => (isDark() ? preset.preview.dark : preset.preview.light);
              return (
                <Radio
                  testID={`theme-preset-${preset.id}`}
                  checked={active()}
                  onChange={() => props.settings.setThemePreset(preset.id)}
                  class="w-[132px] rounded-lg border p-2 gap-2 cursor-pointer transition-colors"
                  classList={{
                    "border-primary bg-primary/10": active(),
                    "border-border bg-background/50 hover:bg-secondary/50": !active(),
                  }}
                >
                  <View
                    class="h-7 rounded border border-border/50 flex-row items-center justify-between px-1.5 overflow-hidden"
                    style={{ backgroundColor: swatch().bg }}
                  >
                    <View
                      class="w-7 h-4 rounded-sm"
                      style={{ backgroundColor: swatch().card }}
                    />
                    <View class="flex-row items-center gap-1">
                      <View
                        class="w-3 h-3 rounded-full"
                        style={{ backgroundColor: swatch().primary }}
                      />
                      <View class="w-2 h-2 rounded-full bg-emerald-500" />
                    </View>
                  </View>
                  <View class="flex-row items-center justify-between gap-1">
                    <Text
                      class="text-[11px] font-medium"
                      classList={{
                        "text-foreground": active(),
                        "text-muted-foreground": !active(),
                      }}
                    >
                      {translate(preset.labelKey)}
                    </Text>
                    <If when={active()}>
                      <LucideIcon name="check" size={12} tone="primary" strokeWidth={2.5} />
                    </If>
                  </View>
                </Radio>
              );
            })}
          </RadioGroup>
        </View>

        {/* Language */}
        <View class="flex-row items-center justify-between gap-3 pt-3 border-t border-border/70">
          <Text class="text-xs font-semibold text-foreground">{translate("language.label")}</Text>
          {languagePicker()}
        </View>
      </View>
    );
  };

  const currentNav = () => NAV_ITEMS.find((n) => n.id === props.activeTab()) ?? NAV_ITEMS[0];

  return (
    <Dialog
      testID={props.connected() ? "settings-dialog" : "account-dialog"}
      open={props.open()}
      animation="fade"
      closeOnEscape={!!props.onClose && !busy()}
      closeOnBackdropPress={!!props.onClose && !busy()}
      onOpenChange={(e) => {
        if (!e.open && !busy()) props.onClose?.();
      }}
      backdropClass="bg-black/60"
      class={props.connected()
        ? "w-[660px] max-w-[94%] h-[510px] max-h-[88%] rounded-xl border border-border bg-card overflow-hidden"
        : "w-[444px] max-w-[92%] rounded-xl border border-border bg-card p-4 gap-3"}
      style={{ margin: "auto", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)" }}
    >
      <If
        when={props.connected()}
        else={
          <View class="gap-3">
            <View class="flex-row items-start justify-between gap-2">
              <View class="flex-row items-center gap-2.5 flex-1">
                <AppLogo size={34} testID="account-dialog-logo" />
                <View class="gap-0.5 flex-1">
                  <Text class="text-sm font-semibold text-foreground">{translate("connection.title")}</Text>
                  <Text class="text-[11px] text-muted-foreground">
                    {translate("connection.scope")}
                  </Text>
                </View>
              </View>
            </View>

            <View class="flex-row items-center justify-between">
              <Text class="text-[11px] font-medium text-foreground">{translate("language.label")}</Text>
              {languagePicker()}
            </View>

            {bitgetAuthForm()}
          </View>
        }
      >
        <View class="flex-1 flex-row min-h-0">
          {/* Left Settings Sidebar */}
          <View class="w-[176px] border-r border-border bg-muted/25 p-3 gap-1">
            <View class="flex-row items-center gap-2 px-2 pb-2.5 mb-1 border-b border-border/60">
              <AppLogo size={20} testID="settings-dialog-logo" />
              <Text class="text-xs font-bold text-foreground">{translate("settings.title")}</Text>
            </View>
            <View role="tablist" class="gap-0.5">
              {NAV_ITEMS.map((item) => {
                const active = () => props.activeTab() === item.id;
                return (
                  <View
                    testID={`settings-tab-${item.id}`}
                    role="tab"
                    accessibilityState={{ selected: active() }}
                    onPress={() => props.onTabChange(item.id)}
                    class="flex-row items-center gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors"
                    classList={{
                      "bg-primary/12": active(),
                      "hover:bg-secondary/60": !active(),
                    }}
                  >
                    <LucideIcon name={item.icon} size={14} tone={active() ? "primary" : "muted"} />
                    <Text
                      class="text-xs font-medium flex-1"
                      classList={{
                        "text-foreground font-semibold": active(),
                        "text-muted-foreground": !active(),
                      }}
                    >
                      {translate(item.labelKey)}
                    </Text>
                    <If when={item.id === "bitget"}>
                      <View class="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    </If>
                  </View>
                );
              })}
            </View>
          </View>

          {/* Right Settings Content Pane */}
          <View class="flex-1 min-w-0 min-h-0">
            <View class="flex-row items-start justify-between gap-2 px-5 py-3.5 border-b border-border/70">
              <View class="gap-0.5 flex-1">
                <Text class="text-sm font-semibold text-foreground">{translate(currentNav().labelKey)}</Text>
                <Text class="text-[11px] text-muted-foreground">{translate(currentNav().descKey)}</Text>
              </View>
              <View
                testID="settings-dialog-close"
                role="button"
                tooltip={translate("common.close")}
                accessibilityLabel={translate("settings.close")}
                onPress={() => { if (!busy()) props.onClose?.(); }}
                class="w-6 h-6 rounded items-center justify-center hover:bg-secondary cursor-pointer"
              >
                <LucideIcon name="x" size={14} tone="muted" />
              </View>
            </View>

            <Scroll class="flex-1" contentClass="p-5">
              <If when={props.activeTab() === "trading"}>{tradingTab()}</If>
              <If when={props.activeTab() === "market"}>{marketTab()}</If>
              <If when={props.activeTab() === "appearance"}>{appearanceTab()}</If>
              <If when={props.activeTab() === "bitget"}>{bitgetAuthForm()}</If>
            </Scroll>
          </View>
        </View>
      </If>
    </Dialog>
  );
}
