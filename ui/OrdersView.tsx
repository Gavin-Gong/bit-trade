import { t as translate } from "nsh/i18n";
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
          <Text class="text-[11px] font-medium text-muted-foreground mr-1">{translate("order.symbol")}</Text>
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
          tooltip={translate("orders.refresh")}
          accessibilityLabel={translate("orders.refresh")}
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
            <Text class="text-xs font-semibold text-foreground">{translate("activity.orders")}</Text>
            <View class="px-1.5 py-0.5 rounded-full bg-primary/15">
              <Text class="text-[10px] font-semibold text-primary">{props.openOrders().length}</Text>
            </View>
          </View>
          <Text class="text-[11px] text-muted-foreground">
            {translate("orders.symbolHint", { symbol: props.selectedSymbol() || "--" })}
          </Text>
        </View>

        <If
          when={props.openError()}
          else={
            <If
              when={props.openOrders().length > 0}
              else={
                <View testID="open-orders-empty" class="py-7 px-4 items-center gap-1">
                  <Text class="text-xs font-medium text-foreground">{translate("orders.noneOpen")}</Text>
                  <Text class="text-[11px] text-muted-foreground">
                    {translate("orders.emptyHint")}
                  </Text>
                </View>
              }
            >
              <View>
                <View class="flex-row items-center px-4 py-1.5 bg-muted/30 border-b border-border/70">
                  <Text class="w-[100px] text-[10px] font-semibold text-muted-foreground">{translate("order.symbol")}</Text>
                  <Text class="w-[82px] text-[10px] font-semibold text-muted-foreground">{translate("order.sideType")}</Text>
                  <Text class="w-[78px] text-[10px] font-semibold text-muted-foreground">{translate("order.lots")}</Text>
                  <Text class="w-[96px] text-[10px] font-semibold text-muted-foreground">{translate("order.price")}</Text>
                  <Text class="flex-1 text-[10px] font-semibold text-muted-foreground">{translate("order.identifiers")}</Text>
                  <Text class="w-[68px] text-[10px] font-semibold text-muted-foreground text-right">{translate("common.actions")}</Text>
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
                          {o().side === "buy" ? translate("side.buy") : translate("side.sell")}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground">
                          {o().orderType === "limit" ? translate("order.limitPriceType") : translate("order.marketPrice")}
                        </Text>
                      </View>
                      <Text class="w-[78px] text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {o().qty}{" "}{translate("unit.lots")}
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
                          tooltip={translate("cancel.openById", { orderId: o().orderId })}
                          accessibilityLabel={translate("cancel.openById", { orderId: o().orderId })}
                          accessibilityState={{ disabled: props.tradeBusy() }}
                          onPress={() => {
                            if (!props.tradeBusy()) props.onRequestCancel(o());
                          }}
                          class="px-2.5 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 cursor-pointer"
                          classList={{ "opacity-40": props.tradeBusy() }}
                        >
                          <Text class="text-[11px] font-semibold text-rose-500">{translate("cancel.action")}</Text>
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
                {isPermissionError(err()) ? translate("orders.openPermission") : translate("orders.openFailed")}
              </Text>
              <Text class="text-[11px] text-muted-foreground">{err()}</Text>
              <View
                role="button"
                tooltip={translate("orders.reloadOpen")}
                onPress={props.onRefresh}
                class="flex-row items-center gap-1.5 px-2.5 py-1 rounded bg-secondary hover:bg-secondary/80 cursor-pointer"
              >
                <LucideIcon name="refresh-cw" size={12} tone="foreground" />
                <Text class="text-xs font-medium text-foreground">{translate("common.retry")}</Text>
              </View>
            </View>
          )}
        </If>
      </View>

      {/* Historical Orders Section */}
      <View testID="history-orders-card">
        <View class="flex-row items-center justify-between flex-wrap gap-2 px-4 py-2 border-b border-border/70 bg-muted/20">
          <View class="flex-row items-center gap-2">
            <Text class="text-xs font-semibold text-foreground">{translate("orders.history")}</Text>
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
                  {days <= 30 ? translate("orders.lastDays", { days }) : translate("orders.daysAgo", { start: days - 30, days })}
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
                  <Text class="text-xs font-medium text-foreground">{translate("orders.noHistory")}</Text>
                  <Text class="text-[11px] text-muted-foreground">
                    {props.selectedSymbol()}
                  </Text>
                  <If when={props.historyPage() > 1}><View role="button" onPress={props.onPrevHistoryPage} class="p-1 cursor-pointer">
                    <Text class="text-xs text-primary">{translate("orders.goBack")}</Text>
                  </View></If>
                </View>
              }
            >
              <View>
                <View class="flex-row items-center px-4 py-1.5 bg-muted/30 border-b border-border/70">
                  <Text class="w-[100px] text-[10px] font-semibold text-muted-foreground">{translate("order.symbol")}</Text>
                  <Text class="w-[82px] text-[10px] font-semibold text-muted-foreground">{translate("order.sideType")}</Text>
                  <Text class="w-[108px] text-[10px] font-semibold text-muted-foreground">{translate("order.filledQty")}</Text>
                  <Text class="w-[96px] text-[10px] font-semibold text-muted-foreground">{translate("common.price")}</Text>
                  <Text class="w-[88px] text-[10px] font-semibold text-muted-foreground">{translate("common.status")}</Text>
                  <Text class="flex-1 text-[10px] font-semibold text-muted-foreground text-right">{translate("order.identifiers")}</Text>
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
                          {o().side === "buy" ? translate("side.buy") : translate("side.sell")}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground">
                          {o().orderType === "limit" ? translate("order.limitPriceType") : translate("order.marketPrice")}
                        </Text>
                      </View>
                      <Text class="w-[108px] text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {o().cumExecQty} / {o().qty}{" "}{translate("unit.lots")}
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
                  {translate("page.summary", { page: props.historyPage(), count: props.historyOrders().length })}
                </Text>
                <View class="flex-row items-center gap-1">
                  <View
                    testID="history-prev-btn"
                    role="button"
                    tooltip={translate("page.previous")}
                    accessibilityLabel={translate("page.previous")}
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
                    tooltip={translate("page.next")}
                    accessibilityLabel={translate("page.next")}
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
                {isPermissionError(err()) ? translate("orders.historyPermission") : translate("orders.historyFailed")}
              </Text>
              <Text class="text-[11px] text-muted-foreground">{err()}</Text>
              <View
                role="button"
                tooltip={translate("orders.reloadHistory")}
                onPress={props.onRefresh}
                class="flex-row items-center gap-1.5 px-2.5 py-1 rounded bg-secondary hover:bg-secondary/80 cursor-pointer"
              >
                <LucideIcon name="refresh-cw" size={12} tone="foreground" />
                <Text class="text-xs font-medium text-foreground">{translate("common.retry")}</Text>
              </View>
            </View>
          )}
        </If>
      </View>
    </Scroll>
  );
}
