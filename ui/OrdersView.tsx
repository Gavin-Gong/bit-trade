import { Scroll, Text, View } from "nsh";
import type { HistoricalOrder, Instrument, Order } from "../cfd/model";
import type { PendingTrade } from "../cfd/session";
import { isPermissionError, orderStatusLabel } from "./format";

export interface OrdersViewProps {
  instruments: () => Pick<Instrument, "symbol">[];
  selectedSymbol: () => string;
  openOrders: () => Order[];
  historyOrders: () => HistoricalOrder[];
  historyPage: () => number;
  historyHasNext: () => boolean;
  historyDays: () => 7 | 30;
  loading: () => boolean;
  openError: () => string | null;
  historyError: () => string | null;
  pendingTrade: () => PendingTrade | null;
  tradeBusy: () => boolean;
  onSelectSymbol: (symbol: string) => void;
  onHistoryDaysChange: (days: 7 | 30) => void;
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
    <Scroll testID="orders-view" class="flex-1" contentClass="p-4 gap-4">
      {/* Symbol Scope Bar */}
      <View class="flex-row items-center justify-between flex-wrap gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <View class="flex-row items-center flex-wrap gap-2">
          <Text class="text-xs font-semibold text-muted-foreground mr-1">按品种查看订单</Text>
          <Each of={props.instruments()} key={(i) => i.symbol}>
            {(inst) => {
              const active = () => inst().symbol === props.selectedSymbol();
              return (
                <View
                  testID={`orders-symbol-${inst().symbol}`}
                  role="button"
                  accessibilityState={{ selected: active() }}
                  onPress={() => props.onSelectSymbol(inst().symbol)}
                  class="px-3 py-1.5 rounded-lg border cursor-pointer"
                  classList={{
                    "bg-primary text-primary-foreground border-primary": active(),
                    "bg-secondary/50 border-border hover:bg-secondary": !active(),
                  }}
                >
                  <Text
                    class="text-xs font-semibold"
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
          onPress={props.onRefresh}
          class="px-3 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
        >
          <Text class="text-xs font-medium text-foreground">
            {props.loading() ? "刷新中..." : "刷新订单"}
          </Text>
        </View>
      </View>

      {/* Open Orders Card */}
      <View testID="open-orders-card" class="rounded-xl border border-border bg-card overflow-hidden">
        <View class="flex-row items-center justify-between px-4 py-3 border-b border-border">
          <View class="flex-row items-center gap-2">
            <Text class="text-sm font-semibold text-foreground">当前挂单</Text>
            <View class="px-2 py-0.5 rounded-full bg-primary/15">
              <Text class="text-xs font-semibold text-primary">{props.openOrders().length}</Text>
            </View>
          </View>
          <Text class="text-xs text-muted-foreground">
            品种 {props.selectedSymbol() || "--"} · 支持单笔按 orderId 撤单
          </Text>
        </View>

        <If
          when={props.openError()}
          else={
            <If
              when={props.openOrders().length > 0}
              else={
                <View testID="open-orders-empty" class="py-10 px-4 items-center gap-1.5">
                  <Text class="text-sm font-medium text-foreground">当前品种暂无挂单</Text>
                  <Text class="text-xs text-muted-foreground">
                    提交未立即成交的限价单后，会在此显示订单号 (orderId) 与请求号 (trxId)。
                  </Text>
                </View>
              }
            >
              <View>
                <View class="flex-row items-center px-4 py-2 bg-muted/35 border-b border-border">
                  <Text class="w-[110px] text-[11px] font-semibold text-muted-foreground">品种</Text>
                  <Text class="w-[86px] text-[11px] font-semibold text-muted-foreground">方向 / 类型</Text>
                  <Text class="w-[84px] text-[11px] font-semibold text-muted-foreground">委托手数</Text>
                  <Text class="w-[104px] text-[11px] font-semibold text-muted-foreground">委托价格</Text>
                  <Text class="flex-1 text-[11px] font-semibold text-muted-foreground">订单号 / 请求号</Text>
                  <Text class="w-[80px] text-[11px] font-semibold text-muted-foreground text-right">操作</Text>
                </View>
                <Each of={props.openOrders()} key={(o) => o.orderId}>
                  {(o) => (
                    <View testID={`open-order-row-${o().orderId}`} class="flex-row items-center px-4 py-3 border-b border-border/70 hover:bg-muted/20">
                      <Text class="w-[110px] text-xs font-semibold text-foreground">{o().symbol}</Text>
                      <View class="w-[86px] flex-row items-center gap-1">
                        <Text
                          class="text-xs font-semibold"
                          classList={{
                            "text-emerald-500": o().side === "buy",
                            "text-rose-500": o().side === "sell",
                          }}
                        >
                          {o().side === "buy" ? "买入" : "卖出"}
                        </Text>
                        <Text class="text-xs text-muted-foreground">
                          {o().orderType === "limit" ? "限价" : "市价"}
                        </Text>
                      </View>
                      <Text class="w-[84px] text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {o().qty} 手
                      </Text>
                      <Text class="w-[104px] text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {o().price}
                      </Text>
                      <View class="flex-1 gap-0.5">
                        <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          orderId: {o().orderId}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          trxId: {o().trxId}
                        </Text>
                      </View>
                      <View class="w-[80px] items-end">
                        <View
                          testID={`cancel-order-btn-${o().orderId}`}
                          role="button"
                          accessibilityLabel={`撤销挂单 ${o().orderId}`}
                          accessibilityState={{ disabled: props.pendingTrade() !== null || props.tradeBusy() }}
                          onPress={() => {
                            if (!props.pendingTrade() && !props.tradeBusy()) props.onRequestCancel(o());
                          }}
                          class="px-3 py-1.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 cursor-pointer"
                          classList={{ "opacity-40": props.pendingTrade() !== null || props.tradeBusy() }}
                        >
                          <Text class="text-xs font-semibold text-rose-500">撤单</Text>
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
            <View testID="open-orders-error" class="p-6 items-center gap-2.5">
              <Text class="text-sm font-semibold text-rose-500">
                {isPermissionError(err()) ? "缺少读取挂单权限" : "挂单列表读取失败"}
              </Text>
              <Text class="text-xs text-muted-foreground">{err()}</Text>
              <View role="button" onPress={props.onRefresh} class="px-3.5 py-1.5 rounded-md bg-secondary cursor-pointer">
                <Text class="text-xs font-medium text-foreground">重新加载</Text>
              </View>
            </View>
          )}
        </If>
      </View>

      {/* Historical Orders Card */}
      <View testID="history-orders-card" class="rounded-xl border border-border bg-card overflow-hidden">
        <View class="flex-row items-center justify-between flex-wrap gap-2 px-4 py-3 border-b border-border">
          <View class="flex-row items-center gap-2">
            <Text class="text-sm font-semibold text-foreground">历史订单</Text>
            <Text class="text-xs text-muted-foreground">单次查询最多 30 天，支持近 90 天回溯</Text>
          </View>
          <View class="flex-row items-center gap-1.5">
            {([7, 30] as const).map((days) => (
              <View
                testID={`history-range-${days}d`}
                role="button"
                accessibilityState={{ selected: props.historyDays() === days }}
                onPress={() => props.onHistoryDaysChange(days)}
                class="px-2.5 py-1 rounded-md cursor-pointer"
                classList={{
                  "bg-primary": props.historyDays() === days,
                  "bg-secondary/60 hover:bg-secondary": props.historyDays() !== days,
                }}
              >
                <Text
                  class="text-xs font-medium"
                  classList={{
                    "text-primary-foreground": props.historyDays() === days,
                    "text-muted-foreground": props.historyDays() !== days,
                  }}
                >
                  近 {days} 天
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
                <View testID="history-orders-empty" class="py-10 px-4 items-center gap-1.5">
                  <Text class="text-sm font-medium text-foreground">当前时间范围内暂无历史订单</Text>
                  <Text class="text-xs text-muted-foreground">
                    成交、部分成交或撤销的订单会在历史记录中按时间倒序展示。
                  </Text>
                </View>
              }
            >
              <View>
                <View class="flex-row items-center px-4 py-2 bg-muted/35 border-b border-border">
                  <Text class="w-[110px] text-[11px] font-semibold text-muted-foreground">品种</Text>
                  <Text class="w-[90px] text-[11px] font-semibold text-muted-foreground">方向 / 类型</Text>
                  <Text class="w-[116px] text-[11px] font-semibold text-muted-foreground">已成交 / 委托</Text>
                  <Text class="w-[100px] text-[11px] font-semibold text-muted-foreground">价格</Text>
                  <Text class="w-[96px] text-[11px] font-semibold text-muted-foreground">状态</Text>
                  <Text class="flex-1 text-[11px] font-semibold text-muted-foreground text-right">订单号 / 请求号</Text>
                </View>
                <Each of={props.historyOrders()} key={(o) => o.orderId}>
                  {(o) => (
                    <View testID={`history-order-row-${o().orderId}`} class="flex-row items-center px-4 py-3 border-b border-border/70 hover:bg-muted/20">
                      <Text class="w-[110px] text-xs font-semibold text-foreground">{o().symbol}</Text>
                      <View class="w-[90px] flex-row items-center gap-1">
                        <Text
                          class="text-xs font-semibold"
                          classList={{
                            "text-emerald-500": o().side === "buy",
                            "text-rose-500": o().side === "sell",
                          }}
                        >
                          {o().side === "buy" ? "买入" : "卖出"}
                        </Text>
                        <Text class="text-xs text-muted-foreground">
                          {o().orderType === "limit" ? "限价" : "市价"}
                        </Text>
                      </View>
                      <Text class="w-[116px] text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {o().cumExecQty} / {o().qty} 手
                      </Text>
                      <Text class="w-[100px] text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {o().price}
                      </Text>
                      <View class="w-[96px]">
                        <View class={`self-start px-2 py-0.5 rounded-full ${statusTone(o().status)}`}>
                          <Text class="text-[11px] font-semibold">
                            {orderStatusLabel(o().status)}
                          </Text>
                        </View>
                      </View>
                      <View class="flex-1 items-end gap-0.5">
                        <Text class="text-xs text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          {o().orderId}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          {o().trxId}
                        </Text>
                      </View>
                    </View>
                  )}
                </Each>
              </View>

              {/* Pagination Footer */}
              <View class="flex-row items-center justify-between px-4 py-2.5 border-t border-border bg-muted/20">
                <Text testID="history-page-indicator" class="text-xs text-muted-foreground">
                  第 {props.historyPage()} 页 · 本页 {props.historyOrders().length} 条
                </Text>
                <View class="flex-row items-center gap-2">
                  <View
                    testID="history-prev-btn"
                    role="button"
                    accessibilityState={{ disabled: props.historyPage() <= 1 || props.loading() }}
                    onPress={() => {
                      if (props.historyPage() > 1 && !props.loading()) props.onPrevHistoryPage();
                    }}
                    class="px-3 py-1 rounded-md border border-border bg-secondary/60 hover:bg-secondary cursor-pointer"
                    classList={{ "opacity-40": props.historyPage() <= 1 || props.loading() }}
                  >
                    <Text class="text-xs font-medium text-foreground">上一页</Text>
                  </View>
                  <View
                    testID="history-next-btn"
                    role="button"
                    accessibilityState={{ disabled: !props.historyHasNext() || props.loading() }}
                    onPress={() => {
                      if (props.historyHasNext() && !props.loading()) props.onNextHistoryPage();
                    }}
                    class="px-3 py-1 rounded-md border border-border bg-secondary/60 hover:bg-secondary cursor-pointer"
                    classList={{ "opacity-40": !props.historyHasNext() || props.loading() }}
                  >
                    <Text class="text-xs font-medium text-foreground">下一页</Text>
                  </View>
                </View>
              </View>
            </If>
          }
        >
          {(err) => (
            <View testID="history-orders-error" class="p-6 items-center gap-2.5">
              <Text class="text-sm font-semibold text-rose-500">
                {isPermissionError(err()) ? "缺少读取历史订单权限" : "历史订单读取失败"}
              </Text>
              <Text class="text-xs text-muted-foreground">{err()}</Text>
              <View role="button" onPress={props.onRefresh} class="px-3.5 py-1.5 rounded-md bg-secondary cursor-pointer">
                <Text class="text-xs font-medium text-foreground">重新加载</Text>
              </View>
            </View>
          )}
        </If>
      </View>
    </Scroll>
  );
}
