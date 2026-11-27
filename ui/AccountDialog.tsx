import { batch, signal, Storage, Text, View } from "nsh";
import { Dialog, Input } from "nsh/base";
import { connectAccount, forgetCredentials, loadCredentials, paperAccount, saveCredentials } from "../cfd";
import type { ConnectedAccount, Credentials } from "../cfd";
import { AppLogo, LucideIcon } from "./Icons";

export interface AccountDialogProps {
  open: () => boolean;
  onClose?: () => void;
  onConnect: (account: ConnectedAccount, warning?: string) => void;
  onSwitchDemo?: () => void;
}

export function AccountDialog(props: AccountDialogProps) {
  const apiKey = signal("");
  const secret = signal("");
  const passphrase = signal("");
  const saveToKeychain = signal(true);
  const profile = signal<"live" | "demo">("live");
  let useLiveFallback = false;
  const busy = signal(false);
  const status = signal<{ tone: "info" | "ok" | "error"; text: string } | null>(null);

  async function handleLoadKeychain(automatic = false) {
    busy.set(true);
    status.set(null);
    try {
      let stored = await loadCredentials(profile());
      const borrowed = !stored && useLiveFallback;
      if (borrowed) stored = await loadCredentials("live");
      if (!stored) {
        if (!automatic) status.set({ tone: "info", text: "此账户尚未保存凭证" });
      } else {
        batch(() => {
          apiKey.set(stored.apiKey);
          secret.set(stored.secret);
          passphrase.set(stored.passphrase);
          status.set({ tone: "ok", text: borrowed ? "已载入实盘凭证用于模拟" : "已载入保存的凭证" });
        });
      }
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : "读取钥匙串失败" });
    } finally {
      busy.set(false);
    }
  }

  async function selectProfile(next: "live" | "demo", fromLive = false) {
    profile.set(next);
    useLiveFallback = fromLive;
    apiKey.set("");
    secret.set("");
    passphrase.set("");
    await handleLoadKeychain(true);
  }
  busy.set(true);
  void Storage.getItem("lastCredentialProfile").catch(() => null).then(last =>
    selectProfile(last === "demo" || last === "demo-from-live" ? "demo" : "live", last === "demo-from-live"));

  async function handleForgetKeychain() {
    busy.set(true);
    status.set(null);
    try {
      await forgetCredentials(profile());
      useLiveFallback = false;
      await Storage.setItem("lastCredentialProfile", profile());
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
      const verified = await connectAccount(creds);
      const account = profile() === "demo" && verified.mode === "live" ? paperAccount(verified) : verified;
      let warning: string | undefined;
      if (saveToKeychain()) {
        try { await saveCredentials(creds, account.mode); }
        catch { warning = "凭证未能保存到 macOS 钥匙串"; }
      }
      await Storage.setItem("lastCredentialProfile", account.mode).catch(() => {});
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

      <View role="tablist" class="flex-row gap-1 rounded-md bg-secondary p-1">
        {(["live", "demo"] as const).map(mode => (
          <View testID={`credential-profile-${mode}`} role="tab" accessibilityState={{ selected: profile() === mode }}
            onPress={() => { if (!busy() && profile() !== mode) void selectProfile(mode); }}
            class="flex-1 items-center py-1 rounded cursor-pointer" classList={{ "bg-background": profile() === mode }}>
            <Text class="text-xs font-semibold text-foreground">{mode === "live" ? "实盘" : "模拟"}</Text>
          </View>
        ))}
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
            accessibilityState={{ checked: saveToKeychain() }}
            onPress={() => saveToKeychain.update((v) => !v)}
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
                <LucideIcon name="check" size={10} tone="white" strokeWidth={3} />
              </If>
            </View>
            <Text class="text-[11px] text-muted-foreground">在钥匙串记住此账户</Text>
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
        <If when={!!props.onSwitchDemo}><View
          testID="use-demo-btn"
          role="button"
          onPress={() => { if (!busy()) props.onSwitchDemo?.(); }}
          class="px-3 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
        >
          <Text class="text-xs font-medium text-foreground">
            使用模拟账户
          </Text>
        </View></If>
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
