import { Scroll, Text, View } from "nsh";
import type { HistoricalOrder, Instrument, Order } from "../cfd/model";
import { isPermissionError, orderStatusLabel } from "./format";
import { LucideIcon } from "./Icons";

export interface OrdersViewProps {
  instruments: () => Pick<Instrument, "symbol">[];
  selectedSymbol: () => string;
  openOrders: () => Order[];
  historyOrders: () => HistoricalOrder[];
  historyPage: () => number;
  historyHasNext: () => boolean;
  historyDays: () => 7 | 30 | 60 | 90;
  loading: () => boolean;
  openError: () => string | null;
  historyError: () => string | null;
  tradeBusy: () => boolean;
  onSelectSymbol: (symbol: string) => void;
  onHistoryDaysChange: (days: 7 | 30 | 60 | 90) => void;
  onPrevHistoryPage: () => void;
  onNextHistoryPage: () => void;
  onRefresh: () => void;
  onRequestCancel: (order: Order) => void;
}

export function OrdersView(props: OrdersViewProps) {
  function statusTone(status: HistoricalOrder["status"]) {
    if (status === "filled") return "bg-emerald-500/15 text-emerald-500";
    if (status === "partially_filled") return "bg-amber-500/15 text-amber-500";
    return "bg-secondary text-muted-foreground";
  }

  return (
    <Scroll testID="orders-view" class="flex-1 bg-background">
      {/* Flat Symbol Scope Toolbar */}
      <View class="flex-row items-center justify-between flex-wrap gap-2 px-4 py-2 border-b border-border bg-card/40">
        <View class="flex-row items-center flex-wrap gap-1.5">
          <Text class="text-[11px] font-medium text-muted-foreground mr-1">品种</Text>
          <Each of={props.instruments()} key={(i) => i.symbol}>
            {(inst) => {
              const active = () => inst().symbol === props.selectedSymbol();
              return (
                <View
                  testID={`orders-symbol-${inst().symbol}`}
                  role="button"
                  accessibilityState={{ selected: active() }}
                  onPress={() => props.onSelectSymbol(inst().symbol)}
                  class="px-2 py-1 rounded cursor-pointer transition-colors"
                  classList={{
                    "bg-primary": active(),
                    "bg-secondary/60 hover:bg-secondary": !active(),
                  }}
                >
                  <Text
                    class="text-[11px] font-semibold"
                    classList={{
                      "text-primary-foreground": active(),
                      "text-foreground": !active(),
                    }}
                  >
                    {inst().symbol}
                  </Text>
                </View>
              );
            }}
          </Each>
        </View>

        <View
          testID="orders-refresh-btn"
          role="button"
          tooltip="刷新订单"
          accessibilityLabel="刷新订单"
          onPress={props.onRefresh}
          class="w-7 h-7 rounded-md items-center justify-center hover:bg-secondary cursor-pointer transition-colors"
          classList={{ "opacity-50": props.loading() }}
        >
          <LucideIcon name="refresh-cw" size={14} tone="muted" />
        </View>
      </View>

      {/* Open Orders Section */}
      <View testID="open-orders-card" class="border-b border-border">
        <View class="flex-row items-center justify-between px-4 py-2 border-b border-border/70 bg-muted/20">
          <View class="flex-row items-center gap-1.5">
            <Text class="text-xs font-semibold text-foreground">当前挂单</Text>
            <View class="px-1.5 py-0.5 rounded-full bg-primary/15">
              <Text class="text-[10px] font-semibold text-primary">{props.openOrders().length}</Text>
            </View>
          </View>
          <Text class="text-[11px] text-muted-foreground">
            品种 {props.selectedSymbol() || "--"} · 支持单笔按 orderId 撤单
          </Text>
        </View>

        <If
          when={props.openError()}
          else={
            <If
              when={props.openOrders().length > 0}
              else={
                <View testID="open-orders-empty" class="py-7 px-4 items-center gap-1">
                  <Text class="text-xs font-medium text-foreground">当前品种暂无挂单</Text>
                  <Text class="text-[11px] text-muted-foreground">
                    提交未立即成交的限价单后，会在此显示订单号 (orderId) 与请求号 (trxId)。
                  </Text>
                </View>
              }
            >
              <View>
                <View class="flex-row items-center px-4 py-1.5 bg-muted/30 border-b border-border/70">
                  <Text class="w-[100px] text-[10px] font-semibold text-muted-foreground">品种</Text>
                  <Text class="w-[82px] text-[10px] font-semibold text-muted-foreground">方向 / 类型</Text>
                  <Text class="w-[78px] text-[10px] font-semibold text-muted-foreground">委托手数</Text>
                  <Text class="w-[96px] text-[10px] font-semibold text-muted-foreground">委托价格</Text>
                  <Text class="flex-1 text-[10px] font-semibold text-muted-foreground">订单号 / 请求号</Text>
                  <Text class="w-[68px] text-[10px] font-semibold text-muted-foreground text-right">操作</Text>
                </View>
                <Each of={props.openOrders()} key={(o) => o.orderId}>
                  {(o) => (
                    <View testID={`open-order-row-${o().orderId}`} class="flex-row items-center px-4 py-2 border-b border-border/50 hover:bg-muted/20">
                      <Text class="w-[100px] text-xs font-semibold text-foreground">{o().symbol}</Text>
                      <View class="w-[82px] flex-row items-center gap-1">
                        <Text
                          class="text-xs font-semibold"
                          classList={{
                            "text-emerald-500": o().side === "buy",
                            "text-rose-500": o().side === "sell",
                          }}
                        >
                          {o().side === "buy" ? "买入" : "卖出"}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground">
                          {o().orderType === "limit" ? "限价" : "市价"}
                        </Text>
                      </View>
                      <Text class="w-[78px] text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {o().qty} 手
                      </Text>
                      <Text class="w-[96px] text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {o().price}
                      </Text>
                      <View class="flex-1 gap-0.5">
                        <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          orderId: {o().orderId}
                        </Text>
                        <Text class="text-[10px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          trxId: {o().trxId}
                        </Text>
                      </View>
                      <View class="w-[68px] items-end">
                        <View
                          testID={`cancel-order-btn-${o().orderId}`}
                          role="button"
                          tooltip={`撤销挂单 ${o().orderId}`}
                          accessibilityLabel={`撤销挂单 ${o().orderId}`}
                          accessibilityState={{ disabled: props.tradeBusy() }}
                          onPress={() => {
                            if (!props.tradeBusy()) props.onRequestCancel(o());
                          }}
                          class="px-2.5 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 cursor-pointer"
                          classList={{ "opacity-40": props.tradeBusy() }}
                        >
                          <Text class="text-[11px] font-semibold text-rose-500">撤单</Text>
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
            <View testID="open-orders-error" class="p-5 items-center gap-2">
              <Text class="text-xs font-semibold text-rose-500">
                {isPermissionError(err()) ? "缺少读取挂单权限" : "挂单列表读取失败"}
              </Text>
              <Text class="text-[11px] text-muted-foreground">{err()}</Text>
              <View
                role="button"
                tooltip="重新加载挂单"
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

      {/* Historical Orders Section */}
      <View testID="history-orders-card">
        <View class="flex-row items-center justify-between flex-wrap gap-2 px-4 py-2 border-b border-border/70 bg-muted/20">
          <View class="flex-row items-center gap-2">
            <Text class="text-xs font-semibold text-foreground">历史订单</Text>
            <Text class="text-[11px] text-muted-foreground">{props.selectedSymbol()}</Text>
          </View>
          <View class="flex-row items-center gap-1">
            {([7, 30, 60, 90] as const).map((days) => (
              <View
                testID={`history-range-${days}d`}
                role="button"
                accessibilityState={{ selected: props.historyDays() === days }}
                onPress={() => props.onHistoryDaysChange(days)}
                class="px-2 py-0.5 rounded cursor-pointer"
                classList={{
                  "bg-primary": props.historyDays() === days,
                  "bg-secondary/60 hover:bg-secondary": props.historyDays() !== days,
                }}
              >
                <Text
                  class="text-[11px] font-medium"
                  classList={{
                    "text-primary-foreground": props.historyDays() === days,
                    "text-muted-foreground": props.historyDays() !== days,
                  }}
                >
                  {days <= 30 ? `近 ${days} 天` : `${days - 30}–${days} 天前`}
                </Text>
              </View>
            ))}
          </View>
        </View>

        <If
          when={props.historyError()}
          else={
            <If
              when={props.historyOrders().length > 0}
              else={
                <View testID="history-orders-empty" class="py-8 px-4 items-center gap-1">
                  <Text class="text-xs font-medium text-foreground">当前时间范围内暂无历史订单</Text>
                  <Text class="text-[11px] text-muted-foreground">
                    {props.selectedSymbol()}
                  </Text>
                  <If when={props.historyPage() > 1}><View role="button" onPress={props.onPrevHistoryPage} class="p-1 cursor-pointer">
                    <Text class="text-xs text-primary">返回上一页</Text>
                  </View></If>
                </View>
              }
            >
              <View>
                <View class="flex-row items-center px-4 py-1.5 bg-muted/30 border-b border-border/70">
                  <Text class="w-[100px] text-[10px] font-semibold text-muted-foreground">品种</Text>
                  <Text class="w-[82px] text-[10px] font-semibold text-muted-foreground">方向 / 类型</Text>
                  <Text class="w-[108px] text-[10px] font-semibold text-muted-foreground">已成交 / 委托</Text>
                  <Text class="w-[96px] text-[10px] font-semibold text-muted-foreground">价格</Text>
                  <Text class="w-[88px] text-[10px] font-semibold text-muted-foreground">状态</Text>
                  <Text class="flex-1 text-[10px] font-semibold text-muted-foreground text-right">订单号 / 请求号</Text>
                </View>
                <Each of={props.historyOrders()} key={(o) => o.orderId}>
                  {(o) => (
                    <View testID={`history-order-row-${o().orderId}`} class="flex-row items-center px-4 py-2 border-b border-border/50 hover:bg-muted/20">
                      <Text class="w-[100px] text-xs font-semibold text-foreground">{o().symbol}</Text>
                      <View class="w-[82px] flex-row items-center gap-1">
                        <Text
                          class="text-xs font-semibold"
                          classList={{
                            "text-emerald-500": o().side === "buy",
                            "text-rose-500": o().side === "sell",
                          }}
                        >
                          {o().side === "buy" ? "买入" : "卖出"}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground">
                          {o().orderType === "limit" ? "限价" : "市价"}
                        </Text>
                      </View>
                      <Text class="w-[108px] text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {o().cumExecQty} / {o().qty} 手
                      </Text>
                      <Text class="w-[96px] text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {o().price}
                      </Text>
                      <View class="w-[88px]">
                        <View class={`self-start px-1.5 py-0.5 rounded ${statusTone(o().status)}`}>
                          <Text class="text-[10px] font-semibold">
                            {orderStatusLabel(o().status)}
                          </Text>
                        </View>
                      </View>
                      <View class="flex-1 items-end gap-0.5">
                        <Text class="text-xs text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          {o().orderId}
                        </Text>
                        <Text class="text-[10px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          {o().trxId}
                        </Text>
                      </View>
                    </View>
                  )}
                </Each>
              </View>

              {/* Compact Pagination Footer */}
              <View class="flex-row items-center justify-between px-4 py-2 border-t border-border/70">
                <Text testID="history-page-indicator" class="text-[11px] text-muted-foreground">
                  第 {props.historyPage()} 页 · 本页 {props.historyOrders().length} 条
                </Text>
                <View class="flex-row items-center gap-1">
                  <View
                    testID="history-prev-btn"
                    role="button"
                    tooltip="上一页"
                    accessibilityLabel="上一页"
                    accessibilityState={{ disabled: props.historyPage() <= 1 || props.loading() }}
                    onPress={() => {
                      if (props.historyPage() > 1 && !props.loading()) props.onPrevHistoryPage();
                    }}
                    class="w-7 h-7 rounded-md border border-border/80 bg-secondary/50 hover:bg-secondary items-center justify-center cursor-pointer"
                    classList={{ "opacity-40": props.historyPage() <= 1 || props.loading() }}
                  >
                    <LucideIcon name="chevron-left" size={14} tone="foreground" />
                  </View>
                  <View
                    testID="history-next-btn"
                    role="button"
                    tooltip="下一页"
                    accessibilityLabel="下一页"
                    accessibilityState={{ disabled: !props.historyHasNext() || props.loading() }}
                    onPress={() => {
                      if (props.historyHasNext() && !props.loading()) props.onNextHistoryPage();
                    }}
                    class="w-7 h-7 rounded-md border border-border/80 bg-secondary/50 hover:bg-secondary items-center justify-center cursor-pointer"
                    classList={{ "opacity-40": !props.historyHasNext() || props.loading() }}
                  >
                    <LucideIcon name="chevron-right" size={14} tone="foreground" />
                  </View>
                </View>
              </View>
            </If>
          }
        >
          {(err) => (
            <View testID="history-orders-error" class="p-5 items-center gap-2">
              <Text class="text-xs font-semibold text-rose-500">
                {isPermissionError(err()) ? "缺少读取历史订单权限" : "历史订单读取失败"}
              </Text>
              <Text class="text-[11px] text-muted-foreground">{err()}</Text>
              <View
                role="button"
                tooltip="重新加载历史订单"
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
