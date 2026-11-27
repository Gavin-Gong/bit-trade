import { Scroll, Text, View } from "nsh";
import type { Funds, Position } from "../cfd/model";
import type { PendingTrade } from "../cfd/session";
import { formatMoney, formatSignedMoney, isPermissionError } from "./format";

export interface AccountViewProps {
  mode: () => "demo" | "live";
  funds: () => Funds | null;
  positions: () => Position[];
  fundsError: () => string | null;
  positionsError: () => string | null;
  loading: () => boolean;
  pendingTrade: () => PendingTrade | null;
  tradeBusy: () => boolean;
  onRefresh: () => void;
  onOpenConnect: () => void;
  onRequestClose: (position: Position) => void;
  onJumpToMarket: (symbol: string) => void;
}

export function AccountView(props: AccountViewProps) {
  const marginRatio = () => {
    const f = props.funds();
    if (!f) return 0;
    const equity = Number(f.equity);
    const used = Number(f.marginUsed);
    if (!Number.isFinite(equity) || equity <= 0 || !Number.isFinite(used)) return 0;
    return Math.max(0, Math.min(100, (used / equity) * 100));
  };

  return (
    <Scroll testID="account-view" class="flex-1" contentClass="p-4 gap-4">
      {/* Header Row */}
      <View class="flex-row items-center justify-between flex-wrap gap-3">
        <View class="gap-0.5">
          <Text class="text-base font-semibold text-foreground">账户资金与全部持仓</Text>
          <Text class="text-xs text-muted-foreground">
            个人单账户 CFD 资产概览（本应用不包含资金划转功能）。
          </Text>
        </View>
        <View class="flex-row items-center gap-2">
          <View
            role="button"
            onPress={props.onOpenConnect}
            class="px-3 py-1.5 rounded-md border border-border bg-secondary/60 hover:bg-secondary cursor-pointer"
          >
            <Text class="text-xs font-medium text-foreground">
              {props.mode() === "demo" ? "连接实盘账户" : "账户与钥匙串设置"}
            </Text>
          </View>
          <View
            testID="account-refresh-btn"
            role="button"
            onPress={props.onRefresh}
            class="px-3 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
          >
            <Text class="text-xs font-medium text-foreground">
              {props.loading() ? "刷新中..." : "刷新资产"}
            </Text>
          </View>
        </View>
      </View>

      {/* Funds Overview Card */}
      <If
        when={props.fundsError()}
        else={
          <View testID="funds-overview" class="rounded-xl border border-border bg-card p-4 gap-4">
            <View class="flex-row items-center justify-between flex-wrap gap-3">
              <View class="gap-1">
                <View class="flex-row items-center gap-2">
                  <Text class="text-xs font-medium text-muted-foreground">账户权益 (Equity)</Text>
                  <View class="px-2 py-0.5 rounded bg-secondary">
                    <Text testID="funds-currency" class="text-[11px] font-semibold text-foreground">
                      {props.funds()?.currency ?? "USD"}
                    </Text>
                  </View>
                </View>
                <Text testID="funds-equity" class="text-2xl font-bold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {props.funds() ? `${formatMoney(props.funds()!.equity)} ${props.funds()!.currency}` : "--"}
                </Text>
              </View>

              <View class="items-end gap-1">
                <Text class="text-xs text-muted-foreground">浮动盈亏 (Unrealized PnL)</Text>
                <Text
                  testID="funds-pnl"
                  class="text-xl font-bold"
                  style={{ fontVariant: ["tabular-nums"] }}
                  classList={{
                    "text-emerald-500": Number(props.funds()?.pnl ?? "0") >= 0,
                    "text-rose-500": Number(props.funds()?.pnl ?? "0") < 0,
                  }}
                >
                  {props.funds() ? `${formatSignedMoney(props.funds()!.pnl)} ${props.funds()!.currency}` : "--"}
                </Text>
              </View>
            </View>

            <View class="flex-row flex-wrap gap-3">
              <View class="flex-1 min-w-[160px] rounded-lg border border-border/80 bg-muted/30 p-3 gap-1">
                <Text class="text-xs text-muted-foreground">账户余额 (Balance)</Text>
                <Text testID="funds-balance" class="text-base font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {props.funds() ? `${formatMoney(props.funds()!.balance)} ${props.funds()!.currency}` : "--"}
                </Text>
              </View>
              <View class="flex-1 min-w-[160px] rounded-lg border border-border/80 bg-muted/30 p-3 gap-1">
                <Text class="text-xs text-muted-foreground">可用保证金 (Margin Free)</Text>
                <Text testID="funds-margin-free" class="text-base font-semibold text-emerald-500" style={{ fontVariant: ["tabular-nums"] }}>
                  {props.funds() ? `${formatMoney(props.funds()!.marginFree)} ${props.funds()!.currency}` : "--"}
                </Text>
              </View>
              <View class="flex-1 min-w-[160px] rounded-lg border border-border/80 bg-muted/30 p-3 gap-1">
                <Text class="text-xs text-muted-foreground">已用保证金 (Margin Used)</Text>
                <Text testID="funds-margin-used" class="text-base font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {props.funds() ? `${formatMoney(props.funds()!.marginUsed)} ${props.funds()!.currency}` : "--"}
                </Text>
              </View>
            </View>

            {/* Margin Usage Bar */}
            <View class="gap-1.5">
              <View class="flex-row items-center justify-between">
                <Text class="text-[11px] text-muted-foreground">保证金占用率</Text>
                <Text class="text-[11px] font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {marginRatio().toFixed(1)}%
                </Text>
              </View>
              <View class="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                <View
                  class="h-full rounded-full"
                  classList={{
                    "bg-emerald-500": marginRatio() < 50,
                    "bg-amber-500": marginRatio() >= 50 && marginRatio() < 80,
                    "bg-rose-500": marginRatio() >= 80,
                  }}
                  style={{ width: `${marginRatio()}%` }}
                />
              </View>
            </View>
          </View>
        }
      >
        {(err) => (
          <View testID="funds-error-card" class="rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 items-center gap-2">
            <Text class="text-sm font-semibold text-rose-500">
              {isPermissionError(err()) ? "缺少 UTA 账户只读权限" : "资金详情读取失败"}
            </Text>
            <Text class="text-xs text-muted-foreground">{err()}</Text>
            <View role="button" onPress={props.onRefresh} class="px-3.5 py-1.5 rounded-md bg-card border border-border cursor-pointer">
              <Text class="text-xs font-medium text-foreground">重试</Text>
            </View>
          </View>
        )}
      </If>

      {/* Positions Table Card */}
      <View testID="positions-card" class="rounded-xl border border-border bg-card overflow-hidden">
        <View class="flex-row items-center justify-between px-4 py-3 border-b border-border">
          <View class="flex-row items-center gap-2">
            <Text class="text-sm font-semibold text-foreground">全部持仓</Text>
            <View class="px-2 py-0.5 rounded-full bg-primary/15">
              <Text class="text-xs font-semibold text-primary">{props.positions().length}</Text>
            </View>
          </View>
          <Text class="text-xs text-muted-foreground">同品种持仓以 positionId 区分，支持部分或全部市价平仓</Text>
        </View>

        <If
          when={props.positionsError()}
          else={
            <If
              when={props.positions().length > 0}
              else={
                <View testID="positions-empty" class="py-12 px-4 items-center gap-2">
                  <Text class="text-sm font-medium text-foreground">当前暂无持仓</Text>
                  <Text class="text-xs text-muted-foreground">
                    前往「行情」页面提交市价单或成交限价单后，持仓会在此实时汇总展示。
                  </Text>
                </View>
              }
            >
              <View>
                <View class="flex-row items-center px-4 py-2 bg-muted/35 border-b border-border">
                  <Text class="w-[96px] text-[11px] font-semibold text-muted-foreground">持仓编号</Text>
                  <Text class="w-[116px] text-[11px] font-semibold text-muted-foreground">品种代码</Text>
                  <Text class="w-[68px] text-[11px] font-semibold text-muted-foreground">方向</Text>
                  <Text class="w-[90px] text-[11px] font-semibold text-muted-foreground">持仓手数</Text>
                  <Text class="w-[106px] text-[11px] font-semibold text-muted-foreground">开仓均价</Text>
                  <Text class="flex-1 text-[11px] font-semibold text-muted-foreground">浮动盈亏</Text>
                  <Text class="w-[120px] text-[11px] font-semibold text-muted-foreground text-right">操作</Text>
                </View>
                <Each of={props.positions()} key={(p) => p.positionId}>
                  {(p) => (
                    <View testID={`position-row-${p().positionId}`} class="flex-row items-center px-4 py-3 border-b border-border/70 hover:bg-muted/20">
                      <Text class="w-[96px] text-xs font-medium text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {p().positionId}
                      </Text>
                      <View
                        role="button"
                        onPress={() => props.onJumpToMarket(p().symbol)}
                        class="w-[116px] cursor-pointer"
                      >
                        <Text class="text-xs font-semibold text-primary">{p().symbol}</Text>
                      </View>
                      <View class="w-[68px]">
                        <View
                          class="self-start px-2 py-0.5 rounded"
                          classList={{
                            "bg-emerald-500/15": p().side === "buy",
                            "bg-rose-500/15": p().side === "sell",
                          }}
                        >
                          <Text
                            class="text-[11px] font-semibold"
                            classList={{
                              "text-emerald-500": p().side === "buy",
                              "text-rose-500": p().side === "sell",
                            }}
                          >
                            {p().side === "buy" ? "多头" : "空头"}
                          </Text>
                        </View>
                      </View>
                      <Text
                        testID={`position-qty-${p().positionId}`}
                        class="w-[90px] text-xs font-semibold text-foreground"
                        style={{ fontVariant: ["tabular-nums"] }}
                      >
                        {p().qty} 手
                      </Text>
                      <Text class="w-[106px] text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {p().openPrice}
                      </Text>
                      <Text
                        class="flex-1 text-xs font-semibold"
                        style={{ fontVariant: ["tabular-nums"] }}
                        classList={{
                          "text-emerald-500": Number(p().unrealizedPnl) >= 0,
                          "text-rose-500": Number(p().unrealizedPnl) < 0,
                        }}
                      >
                        {formatSignedMoney(p().unrealizedPnl)} {props.funds()?.currency ?? "USD"}
                      </Text>
                      <View class="w-[120px] flex-row justify-end gap-1.5">
                        <View
                          testID={`close-position-btn-${p().positionId}`}
                          role="button"
                          accessibilityLabel={`平仓 ${p().positionId}`}
                          accessibilityState={{ disabled: props.pendingTrade() !== null || props.tradeBusy() }}
                          onPress={() => {
                            if (!props.pendingTrade() && !props.tradeBusy()) props.onRequestClose(p());
                          }}
                          class="px-3 py-1.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 cursor-pointer"
                          classList={{ "opacity-40": props.pendingTrade() !== null || props.tradeBusy() }}
                        >
                          <Text class="text-xs font-semibold text-amber-500">平仓</Text>
                        </View>
                      </View>
                    </View>
                  )}
                </Each>
              </View>
            </If>
          }
        >
          {(err) => (
            <View testID="positions-error-card" class="p-6 items-center gap-2.5">
              <Text class="text-sm font-semibold text-rose-500">
                {isPermissionError(err()) ? "缺少读取持仓权限" : "持仓列表读取失败"}
              </Text>
              <Text class="text-xs text-muted-foreground">{err()}</Text>
              <View role="button" onPress={props.onRefresh} class="px-3.5 py-1.5 rounded-md bg-secondary cursor-pointer">
                <Text class="text-xs font-medium text-foreground">重试</Text>
              </View>
            </View>
          )}
        </If>
      </View>
    </Scroll>
  );
}
