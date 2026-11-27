import { signal, Text, View } from "nsh";
import { Dialog, Input } from "nsh/base";
import { forgetCredentials, loadCredentials, saveCredentials } from "../cfd";
import type { Credentials } from "../cfd/model";

export interface AccountDialogProps {
  open: () => boolean;
  mode: () => "demo" | "live";
  onClose: () => void;
  onConnectLive: (credentials: Credentials) => Promise<void>;
  onSwitchDemo: () => Promise<void>;
}

export function AccountDialog(props: AccountDialogProps) {
  const apiKey = signal("");
  const secret = signal("");
  const passphrase = signal("");
  const saveToKeychain = signal(true);
  const busy = signal(false);
  const status = signal<{ tone: "info" | "ok" | "error"; text: string } | null>(null);

  async function handleLoadKeychain() {
    busy.set(true);
    status.set(null);
    try {
      const stored = await loadCredentials();
      if (!stored) {
        status.set({ tone: "info", text: "macOS 钥匙串中尚未保存 Bitget CFD 凭证" });
      } else {
        apiKey.set(stored.apiKey);
        secret.set(stored.secret);
        passphrase.set(stored.passphrase);
        status.set({ tone: "ok", text: "已从 macOS 钥匙串载入凭证（密钥已遮蔽）" });
      }
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : "读取钥匙串失败" });
    } finally {
      busy.set(false);
    }
  }

  async function handleForgetKeychain() {
    busy.set(true);
    status.set(null);
    try {
      await forgetCredentials();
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

  async function handleConnectLive() {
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
      await props.onConnectLive(creds);
      if (saveToKeychain()) {
        try {
          await saveCredentials(creds);
        } catch (keychainErr) {
          status.set({
            tone: "info",
            text: `实盘已连接，但保存钥匙串失败：${keychainErr instanceof Error ? keychainErr.message : "未知错误"}`,
          });
          return;
        }
      }
      props.onClose();
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : "连接实盘失败" });
    } finally {
      busy.set(false);
    }
  }

  async function handleUseDemo() {
    busy.set(true);
    status.set(null);
    try {
      await props.onSwitchDemo();
      props.onClose();
    } catch (e) {
      status.set({ tone: "error", text: e instanceof Error ? e.message : "切换模拟账户失败" });
    } finally {
      busy.set(false);
    }
  }

  return (
    <Dialog
      testID="account-dialog"
      open={props.open()}
      animation="fade"
      closeOnEscape={true}
      closeOnBackdropPress={true}
      onOpenChange={(e) => {
        if (!e.open) props.onClose();
      }}
      backdropClass="bg-black/60"
      class="w-[460px] max-w-[92%] rounded-xl border border-border bg-card p-5 gap-4"
      style={{ margin: "auto", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)" }}
    >
      <View class="flex-row items-start justify-between gap-3">
        <View class="gap-1 flex-1">
          <Text class="text-base font-semibold text-foreground">Bitget CFD 账户连接</Text>
          <Text class="text-xs text-muted-foreground">
            个人单账户模式。看行情与 K 线需 UTA 交易只读权限，下单与平仓需读写权限。
          </Text>
        </View>
        <View
          testID="account-dialog-close"
          role="button"
          accessibilityLabel="关闭账户设置"
          onPress={props.onClose}
          class="px-2 py-1 rounded hover:bg-secondary cursor-pointer"
        >
          <Text class="text-xs text-muted-foreground">关闭</Text>
        </View>
      </View>

      {/* Current Mode Card */}
      <View class="flex-row items-center justify-between rounded-lg border border-border bg-muted/40 px-3.5 py-2.5">
        <View class="gap-0.5">
          <Text class="text-xs font-semibold text-foreground">
            当前模式：{props.mode() === "demo" ? "本地模拟账户 (Demo)" : "Bitget 实盘 CFD 账户"}
          </Text>
          <Text class="text-xs text-muted-foreground">
            {props.mode() === "demo"
              ? "使用确定性模拟报价与 10,000 USD 模拟资金，不会向交易所发单。"
              : "直连 api.bitget.com /api/v3/cfd/，保留完整品种后缀。"}
          </Text>
        </View>
        <If when={props.mode() === "live"}>
          <View
            testID="switch-demo-btn"
            role="button"
            onPress={() => { if (!busy()) void handleUseDemo(); }}
            class="px-3 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
          >
            <Text class="text-xs font-medium text-foreground">切回模拟盘</Text>
          </View>
        </If>
      </View>

      {/* Credential Form */}
      <View class="gap-3">
        <View class="gap-1">
          <Text class="text-xs font-medium text-foreground">API Key</Text>
          <Input
            testID="input-api-key"
            value={apiKey()}
            onChange={(e) => apiKey.set(e.value)}
            placeholder="输入 Bitget UTA API Key"
            autoCapitalize="none"
            autoCorrect={false}
            class="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
          />
        </View>

        <View class="gap-1">
          <Text class="text-xs font-medium text-foreground">Secret Key</Text>
          <Input
            testID="input-api-secret"
            value={secret()}
            onChange={(e) => secret.set(e.value)}
            placeholder="输入 Secret Key（界面与日志均隐藏）"
            masked={true}
            autoCapitalize="none"
            autoCorrect={false}
            class="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
          />
        </View>

        <View class="gap-1">
          <Text class="text-xs font-medium text-foreground">Passphrase</Text>
          <Input
            testID="input-api-passphrase"
            value={passphrase()}
            onChange={(e) => passphrase.set(e.value)}
            placeholder="输入 API Passphrase"
            masked={true}
            autoCapitalize="none"
            autoCorrect={false}
            class="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
          />
        </View>

        <View class="flex-row items-center justify-between pt-0.5">
          <View
            role="checkbox"
            accessibilityState={{ checked: saveToKeychain() }}
            onPress={() => saveToKeychain.update((v) => !v)}
            class="flex-row items-center gap-2 cursor-pointer"
          >
            <View
              class="w-4 h-4 rounded border items-center justify-center"
              classList={{
                "bg-primary border-primary": saveToKeychain(),
                "border-input bg-background": !saveToKeychain(),
              }}
            >
              <If when={saveToKeychain()}>
                <Text class="text-[10px] font-bold text-primary-foreground">✓</Text>
              </If>
            </View>
            <Text class="text-xs text-muted-foreground">连接成功后写入 macOS 钥匙串</Text>
          </View>

          <View class="flex-row items-center gap-2">
            <View
              testID="keychain-load-btn"
              role="button"
              onPress={() => { if (!busy()) void handleLoadKeychain(); }}
              class="px-2.5 py-1 rounded border border-border bg-secondary/50 hover:bg-secondary cursor-pointer"
            >
              <Text class="text-xs text-foreground">读取钥匙串</Text>
            </View>
            <View
              testID="keychain-forget-btn"
              role="button"
              onPress={() => { if (!busy()) void handleForgetKeychain(); }}
              class="px-2.5 py-1 rounded border border-border hover:bg-destructive/15 cursor-pointer"
            >
              <Text class="text-xs text-rose-500">清除凭证</Text>
            </View>
          </View>
        </View>
      </View>

      <If when={status()}>
        {(s) => (
          <View
            class="rounded-md px-3 py-2 border"
            classList={{
              "bg-emerald-500/10 border-emerald-500/30": s().tone === "ok",
              "bg-rose-500/10 border-rose-500/30": s().tone === "error",
              "bg-secondary/60 border-border": s().tone === "info",
            }}
          >
            <Text
              class="text-xs"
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

      <View class="flex-row items-center justify-between pt-2 border-t border-border">
        <View
          testID="use-demo-btn"
          role="button"
          onPress={() => { if (!busy()) void handleUseDemo(); }}
          class="px-3.5 py-2 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
        >
          <Text class="text-xs font-medium text-foreground">
            {props.mode() === "demo" ? "重置模拟账户" : "使用模拟账户"}
          </Text>
        </View>
        <View
          testID="connect-live-btn"
          role="button"
          accessibilityState={{ disabled: busy() }}
          onPress={() => { if (!busy()) void handleConnectLive(); }}
          class="px-4 py-2 rounded-md bg-primary hover:bg-primary/90 cursor-pointer"
          classList={{ "opacity-50": busy() }}
        >
          <Text class="text-xs font-semibold text-primary-foreground">
            {busy() ? "正在验证..." : "连接实盘账户"}
          </Text>
        </View>
      </View>
    </Dialog>
  );
}
