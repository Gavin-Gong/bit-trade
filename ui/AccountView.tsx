import { Scroll, Text, View } from "nsh";
import type { Funds, Position } from "../cfd/model";
import { formatMoney, formatSignedMoney, isPermissionError } from "./format";
import { LucideIcon } from "./Icons";

export interface AccountViewProps {
  funds: () => Funds | null;
  positions: () => Position[];
  fundsError: () => string | null;
  positionsError: () => string | null;
  loading: () => boolean;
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
    <Scroll testID="account-view" class="flex-1 bg-background">
      {/* Compact Flat Header Strip */}
      <View class="flex-row items-center justify-between flex-wrap gap-2 px-4 py-2 border-b border-border bg-card/40">
        <View class="flex-row items-center gap-2">
          <Text class="text-xs font-semibold text-foreground">账户资金与持仓</Text>
          <Text class="text-[11px] text-muted-foreground">单账户 CFD 资产概览</Text>
        </View>
        <View class="flex-row items-center gap-1">
          <View
            role="button"
            tooltip="账户连接设置 (⌘K)"
            accessibilityLabel="账户连接设置"
            onPress={props.onOpenConnect}
            class="w-7 h-7 rounded-md items-center justify-center hover:bg-secondary cursor-pointer transition-colors"
          >
            <LucideIcon name="key-round" size={14} tone="muted" />
          </View>
          <View
            testID="account-refresh-btn"
            role="button"
            tooltip="刷新资产与持仓"
            accessibilityLabel="刷新资产与持仓"
            onPress={props.onRefresh}
            class="w-7 h-7 rounded-md items-center justify-center hover:bg-secondary cursor-pointer transition-colors"
            classList={{ "opacity-50": props.loading() }}
          >
            <LucideIcon name="refresh-cw" size={14} tone="muted" />
          </View>
        </View>
      </View>

      {/* Flat Funds Overview Strip (zero nested cards) */}
      <If
        when={props.fundsError()}
        else={
          <View testID="funds-overview" class="px-4 py-3 border-b border-border gap-3">
            <View class="flex-row flex-wrap items-start gap-y-3">
              <View class="min-w-[170px] flex-1 pr-4 gap-0.5">
                <View class="flex-row items-center gap-1.5">
                  <Text class="text-[11px] text-muted-foreground">账户权益</Text>
                  <Text testID="funds-currency" class="text-[10px] font-semibold text-muted-foreground">
                    {props.funds()?.currency ?? "USD"}
                  </Text>
                </View>
                <Text testID="funds-equity" class="text-lg font-bold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {props.funds() ? `${formatMoney(props.funds()!.equity)} ${props.funds()!.currency}` : "--"}
                </Text>
              </View>

              <View class="min-w-[150px] flex-1 px-4 border-l border-border/60 gap-0.5">
                <Text class="text-[11px] text-muted-foreground">浮动盈亏</Text>
                <Text
                  testID="funds-pnl"
                  class="text-lg font-bold"
                  style={{ fontVariant: ["tabular-nums"] }}
                  classList={{
                    "text-emerald-500": Number(props.funds()?.pnl ?? "0") >= 0,
                    "text-rose-500": Number(props.funds()?.pnl ?? "0") < 0,
                  }}
                >
                  {props.funds() ? `${formatSignedMoney(props.funds()!.pnl)} ${props.funds()!.currency}` : "--"}
                </Text>
              </View>

              <View class="min-w-[140px] flex-1 px-4 border-l border-border/60 gap-0.5">
                <Text class="text-[11px] text-muted-foreground">账户余额</Text>
                <Text testID="funds-balance" class="text-sm font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {props.funds() ? `${formatMoney(props.funds()!.balance)} ${props.funds()!.currency}` : "--"}
                </Text>
              </View>

              <View class="min-w-[140px] flex-1 px-4 border-l border-border/60 gap-0.5">
                <Text class="text-[11px] text-muted-foreground">可用保证金</Text>
                <Text testID="funds-margin-free" class="text-sm font-semibold text-emerald-500" style={{ fontVariant: ["tabular-nums"] }}>
                  {props.funds() ? `${formatMoney(props.funds()!.marginFree)} ${props.funds()!.currency}` : "--"}
                </Text>
              </View>

              <View class="min-w-[140px] flex-1 pl-4 border-l border-border/60 gap-0.5">
                <Text class="text-[11px] text-muted-foreground">已用保证金</Text>
                <Text testID="funds-margin-used" class="text-sm font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {props.funds() ? `${formatMoney(props.funds()!.marginUsed)} ${props.funds()!.currency}` : "--"}
                </Text>
              </View>
            </View>

            {/* Slim Margin Usage Bar */}
            <View class="gap-1">
              <View class="flex-row items-center justify-between">
                <Text class="text-[10px] text-muted-foreground">保证金占用率</Text>
                <Text class="text-[10px] font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {marginRatio().toFixed(1)}%
                </Text>
              </View>
              <View class="h-1 w-full rounded-full bg-secondary overflow-hidden">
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
          <View testID="funds-error-card" class="border-b border-rose-500/30 bg-rose-500/10 px-4 py-4 items-center gap-1.5">
            <Text class="text-xs font-semibold text-rose-500">
              CFD 资金详情暂不可用
            </Text>
            <Text class="text-[11px] text-muted-foreground">{err()}</Text>
            <View
              role="button"
              tooltip="重试读取资金"
              onPress={props.onRefresh}
              class="flex-row items-center gap-1.5 px-2.5 py-1 rounded bg-background border border-border cursor-pointer mt-0.5"
            >
              <LucideIcon name="refresh-cw" size={12} tone="foreground" />
              <Text class="text-xs font-medium text-foreground">重试</Text>
            </View>
          </View>
        )}
      </If>

      {/* Flat Positions Table Section */}
      <View testID="positions-card">
        <View class="flex-row items-center justify-between px-4 py-2 border-b border-border/70 bg-muted/20">
          <View class="flex-row items-center gap-1.5">
            <Text class="text-xs font-semibold text-foreground">全部持仓</Text>
            <View class="px-1.5 py-0.5 rounded-full bg-primary/15">
              <Text class="text-[10px] font-semibold text-primary">{props.positions().length}</Text>
            </View>
          </View>
          <Text class="text-[11px] text-muted-foreground">按 positionId 区分，支持部分或全部市价平仓</Text>
        </View>

        <If
          when={props.positionsError()}
          else={
            <If
              when={props.positions().length > 0}
              else={
                <View testID="positions-empty" class="py-10 px-4 items-center gap-1">
                  <Text class="text-xs font-medium text-foreground">当前暂无持仓</Text>
                  <Text class="text-[11px] text-muted-foreground">
                    前往「行情」页面提交市价单或成交限价单后，持仓会在此实时展示。
                  </Text>
                </View>
              }
            >
              <View>
                <View class="flex-row items-center px-4 py-1.5 bg-muted/30 border-b border-border/70">
                  <Text class="w-[88px] text-[10px] font-semibold text-muted-foreground">持仓编号</Text>
                  <Text class="w-[104px] text-[10px] font-semibold text-muted-foreground">品种代码</Text>
                  <Text class="w-[62px] text-[10px] font-semibold text-muted-foreground">方向</Text>
                  <Text class="w-[84px] text-[10px] font-semibold text-muted-foreground">持仓手数</Text>
                  <Text class="w-[98px] text-[10px] font-semibold text-muted-foreground">开仓均价</Text>
                  <Text class="flex-1 text-[10px] font-semibold text-muted-foreground">浮动盈亏</Text>
                  <Text class="w-[84px] text-[10px] font-semibold text-muted-foreground text-right">操作</Text>
                </View>
                <Each of={props.positions()} key={(p) => p.positionId}>
                  {(p) => (
                    <View testID={`position-row-${p().positionId}`} class="flex-row items-center px-4 py-2 border-b border-border/50 hover:bg-muted/20">
                      <Text class="w-[88px] text-xs font-medium text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {p().positionId}
                      </Text>
                      <View
                        role="button"
                        tooltip={`跳转到 ${p().symbol} 行情`}
                        onPress={() => props.onJumpToMarket(p().symbol)}
                        class="w-[104px] cursor-pointer"
                      >
                        <Text class="text-xs font-semibold text-primary">{p().symbol}</Text>
                      </View>
                      <View class="w-[62px]">
                        <View
                          class="self-start px-1.5 py-0.5 rounded"
                          classList={{
                            "bg-emerald-500/15": p().side === "buy",
                            "bg-rose-500/15": p().side === "sell",
                          }}
                        >
                          <Text
                            class="text-[10px] font-semibold"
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
                        class="w-[84px] text-xs font-semibold text-foreground"
                        style={{ fontVariant: ["tabular-nums"] }}
                      >
                        {p().qty} 手
                      </Text>
                      <Text class="w-[98px] text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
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
                      <View class="w-[84px] flex-row justify-end">
                        <View
                          testID={`close-position-btn-${p().positionId}`}
                          role="button"
                          tooltip={`平仓 ${p().positionId}`}
                          accessibilityLabel={`平仓 ${p().positionId}`}
                          accessibilityState={{ disabled: props.tradeBusy() }}
                          onPress={() => {
                            if (!props.tradeBusy()) props.onRequestClose(p());
                          }}
                          class="px-2.5 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 cursor-pointer"
                          classList={{ "opacity-40": props.tradeBusy() }}
                        >
                          <Text class="text-[11px] font-semibold text-amber-500">平仓</Text>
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
            <View testID="positions-error-card" class="p-5 items-center gap-2">
              <Text class="text-xs font-semibold text-rose-500">
                {isPermissionError(err()) ? "缺少读取持仓权限" : "持仓列表读取失败"}
              </Text>
              <Text class="text-[11px] text-muted-foreground">{err()}</Text>
              <View
                role="button"
                tooltip="重试读取持仓"
                onPress={props.onRefresh}
                class="flex-row items-center gap-1.5 px-2.5 py-1 rounded bg-secondary hover:bg-secondary/80 cursor-pointer"
              >
                <LucideIcon name="refresh-cw" size={12} tone="foreground" />
                <Text class="text-xs font-medium text-foreground">重试</Text>
              </View>
            </View>
          )}
        </If>
      </View>
    </Scroll>
  );
}
