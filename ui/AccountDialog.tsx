import { createHash } from "crypto";
import { appInfo, batch, signal, Storage, Text, View } from "nsh";
import { Dialog, Input } from "nsh/base";
import { connectAccount, forgetCredentials, loadCredentials, paperAccount, saveCredentials } from "../cfd";
import type { ConnectedAccount, Credentials } from "../cfd";
import { AppLogo, LucideIcon } from "./Icons";

export interface AccountDialogProps {
  open: () => boolean;
  onSetupRequired: () => void;
  onClose?: () => void;
  onConnect: (account: ConnectedAccount, warning?: string) => void;
}

function accountFingerprint(creds: Credentials) {
  return createHash("sha256").update(creds.apiKey).digest("hex");
}

export function AccountDialog(props: AccountDialogProps) {
  const apiKey = signal("");
  const secret = signal("");
  const passphrase = signal("");
  let savedCredentials: Credentials | null = null;
  const saveToKeychain = signal(true);
  const paperTrading = signal(false);
  const busy = signal(false);
  const status = signal<{ tone: "info" | "ok" | "error"; text: string } | null>(null);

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
      status.set(stored ? { tone: "ok", text: "已载入保存的凭证" } : { tone: "info", text: "此账户尚未保存凭证" });
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : "读取钥匙串失败" });
    } finally {
      busy.set(false);
    }
  }

  async function verifySelection(creds: Credentials, preloadInstruments = false) {
    const verified = await connectAccount(creds, { preloadInstruments });
    return paperTrading() && verified.mode === "live" ? paperAccount(verified) : verified;
  }

  async function restoreConnection() {
    busy.set(true);
    try {
      const choice = await Storage.getItem("lastConnection");
      const [mode, fingerprint] = choice?.split(":") ?? [];
      const last = mode ?? await Storage.getItem("tradingMode") ?? await Storage.getItem("lastCredentialProfile");
      paperTrading.set(last === "demo" || last === "demo-from-live");
      if ((mode === "live" || mode === "demo") && fingerprint && /^[0-9a-f]{64}$/.test(fingerprint)) {
        const stored = await readSavedCredentials();
        if (!stored || accountFingerprint(stored) !== fingerprint) throw new Error("已保存的账户凭证已变更或移除，请重新连接");
        const account = await verifySelection(stored, mode === "live");
        if (account.mode !== mode) throw new Error("此账户当前仅支持模拟交易，请确认后连接");
        props.onConnect(account);
        return;
      }
      if (choice) saveToKeychain.set(false);
      else if (!appInfo().development && await readSavedCredentials()) {
        status.set({ tone: "ok", text: "已载入保存的凭证" });
      }
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : "恢复账户连接失败" });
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
      await Storage.setItem("lastConnection", `${paperTrading() ? "demo" : "live"}:manual`);
      await forgetCredentials();
      savedCredentials = null;
      apiKey.set("");
      secret.set("");
      passphrase.set("");
      status.set({ tone: "info", text: "已从 macOS 钥匙串移除保存的凭证" });
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : "移除钥匙串凭证失败" });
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
      status.set({ tone: "error", text: "请完整填写 API Key、Secret Key 和 Passphrase" });
      return;
    }
    busy.set(true);
    status.set(null);
    try {
      const account = await verifySelection(creds);
      let warning: string | undefined;
      const alreadySaved = savedCredentials?.apiKey === creds.apiKey &&
        savedCredentials.secret === creds.secret && savedCredentials.passphrase === creds.passphrase;
      if (saveToKeychain() && !alreadySaved) {
        try {
          await saveCredentials(creds);
          savedCredentials = creds;
        } catch { warning = "凭证未能保存到 macOS 钥匙串"; }
      }
      paperTrading.set(account.mode === "demo");
      const resume = saveToKeychain() && !warning ? accountFingerprint(creds) : "manual";
      await Storage.setItem("lastConnection", `${account.mode}:${resume}`);
      props.onConnect(account, warning);
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : "连接 Bitget 失败" });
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
            <Text class="text-sm font-semibold text-foreground">账户连接</Text>
            <Text class="text-[11px] text-muted-foreground">
              实盘需要 UTA 交易读写权限。模拟账户使用本地资金。
            </Text>
          </View>
        </View>
        <If when={!!props.onClose}><View
          testID="account-dialog-close"
          role="button"
          tooltip="关闭"
          accessibilityLabel="关闭账户设置"
          onPress={() => { if (!busy()) props.onClose?.(); }}
          class="w-6 h-6 rounded items-center justify-center hover:bg-secondary cursor-pointer"
        >
          <LucideIcon name="x" size={14} tone="muted" />
        </View></If>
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
            placeholder="输入 Bitget UTA API Key"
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
            placeholder="输入 Secret Key（界面与日志均隐藏）"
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
            placeholder="输入 API Passphrase"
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
            <Text class="text-[11px] text-muted-foreground">记住账户并自动连接</Text>
          </View>

          <View class="flex-row items-center gap-1">
            <View
              testID="keychain-load-btn"
              role="button"
              tooltip="从 macOS 钥匙串读取凭证"
              accessibilityLabel="读取钥匙串"
              onPress={() => { if (!busy()) void handleLoadKeychain(); }}
              class="w-7 h-7 rounded-md border border-border/80 bg-secondary/50 hover:bg-secondary items-center justify-center cursor-pointer"
            >
              <LucideIcon name="download" size={13} tone="foreground" />
            </View>
            <View
              testID="keychain-forget-btn"
              role="button"
              tooltip="清除钥匙串中保存的凭证"
              accessibilityLabel="清除凭证"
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
        <View testID="paper-trading" role="checkbox" accessibilityLabel="模拟交易" accessibilityState={{ checked: paperTrading(), disabled: busy() }}
          onPress={() => { if (!busy()) paperTrading.update(v => !v); }} class="flex-row items-center gap-1.5 mr-auto cursor-pointer">
          <View class="w-3.5 h-3.5 rounded border items-center justify-center" classList={{ "bg-primary border-primary": paperTrading(), "border-input": !paperTrading() }}>
            <If when={paperTrading()}><LucideIcon name="check" size={10} tone="primary-foreground" strokeWidth={3} /></If>
          </View>
          <Text class="text-xs text-foreground">模拟交易</Text>
        </View>
        <View
          testID="connect-account-btn"
          role="button"
          accessibilityState={{ disabled: busy() }}
          onPress={() => { if (!busy()) void handleConnect(); }}
          class="px-3.5 py-1.5 rounded-md bg-primary hover:bg-primary/90 cursor-pointer"
          classList={{ "opacity-50": busy() }}
        >
          <Text class="text-xs font-semibold text-primary-foreground">
            {busy() ? "请稍候…" : "验证并连接"}
          </Text>
        </View>
      </View>
    </Dialog>
  );
}
