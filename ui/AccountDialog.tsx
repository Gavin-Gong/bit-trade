import { setLocale, t as translate } from "nsh/i18n";
import { appInfo, batch, signal, Storage, Text, View } from "nsh";
import { Dialog, Input, Radio, RadioGroup } from "nsh/base";
import { accountFingerprint, connectAccount, developmentCredentials, forgetCredentials, loadCredentials, saveCredentials } from "../cfd";
import type { ConnectedAccount, Credentials } from "../cfd";
import { AppLogo, LucideIcon } from "./Icons";

export interface AccountDialogProps {
  open: () => boolean;
  onSetupRequired: () => void;
  onClose?: () => void;
  onConnect: (account: ConnectedAccount, warning?: string) => void;
}

const languages = ["system", "zh-Hans", "en"] as const;
type Language = typeof languages[number];

export function AccountDialog(props: AccountDialogProps) {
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

  return (
    <Dialog
      testID="account-dialog"
      open={props.open()}
      animation="fade"
      closeOnEscape={!!props.onClose && !busy()}
      closeOnBackdropPress={!!props.onClose && !busy()}
      onOpenChange={(e) => {
        if (!e.open && !busy()) props.onClose?.();
      }}
      backdropClass="bg-black/60"
      class="w-[444px] max-w-[92%] rounded-xl border border-border bg-card p-4 gap-3"
      style={{ margin: "auto", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)" }}
    >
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
        <If when={!!props.onClose}><View
          testID="account-dialog-close"
          role="button"
          tooltip={translate("common.close")}
          accessibilityLabel={translate("connection.close")}
          onPress={() => { if (!busy()) props.onClose?.(); }}
          class="w-6 h-6 rounded items-center justify-center hover:bg-secondary cursor-pointer"
        >
          <LucideIcon name="x" size={14} tone="muted" />
        </View></If>
      </View>

      <View class="flex-row items-center justify-between">
        <Text class="text-[11px] font-medium text-foreground">{translate("language.label")}</Text>
        <RadioGroup accessibilityLabel={translate("language.label")} class="flex-row gap-1 rounded-md bg-secondary p-0.5">
          {languages.map(option => (
            <Radio testID={`language-${option}`} checked={language() === option} disabled={busy()}
              onChange={() => { void chooseLanguage(option); }} class="px-2 py-1 rounded cursor-pointer checked:bg-background">
              <Text class="text-[11px] text-foreground">
                {option === "system" ? translate("language.system") : option === "en" ? "English" : "简体中文"}
              </Text>
            </Radio>
          ))}
        </RadioGroup>
      </View>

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
    </Dialog>
  );
}
