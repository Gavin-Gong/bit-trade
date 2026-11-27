import { effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Input } from "nsh/base";
import { isStale, validateOrder } from "../cfd/model";
import type { Candle, Funds, MarketListing, Interval, Order, PlaceOrder, Position, Side, Ticker } from "../cfd/model";
import type { PendingTrade } from "../cfd/session";
import { CandleChart } from "./CandleChart";
import {
  enableLabel,
  formatClockTime,
  formatFixed,
  formatMoney,
  formatPercent,
  formatSignedMoney,
  formatSpread,
  stepDecimal,
  symbolSubtitle,
} from "./format";

export interface MarketViewProps {
  instruments: () => MarketListing[];
  selectedSymbol: () => string;
  tickers: () => Record<string, Ticker>;
  candles: () => Candle[];
  interval: () => Interval;
  candleSide: () => Side;
  candlesLoading: () => boolean;
  candlesError: () => string | null;
  quoteError: () => string | null;
  offline: () => boolean;
  funds: () => Funds | null;
  positions: () => Position[];
  openOrders: () => Order[];
  pendingTrade: () => PendingTrade | null;
  tradeBusy: () => boolean;
  onSelectSymbol: (symbol: string) => void;
  onIntervalChange: (interval: Interval) => void;
  onCandleSideChange: (side: Side) => void;
  onRetryCandles: () => void;
  onRefreshQuotes: () => void;
  onRequestOrderConfirm: (order: PlaceOrder) => void;
  onRequestCancelOrder: (order: Order) => void;
  onRequestClosePosition: (position: Position) => void;
  onNavigateTab: (tab: "orders" | "account") => void;
}

const LOT_PRESETS = ["0.01", "0.10", "0.30", "1.00"];

export function MarketView(props: MarketViewProps) {
  const side = signal<Side>("buy");
  const orderType = signal<"market" | "limit">("market");
  const qty = signal("0.10");
  const limitPrice = signal("");
  const takeProfit = signal("");
  const stopLoss = signal("");
  const bottomTab = signal<"positions" | "orders">("positions");

  const isWide = () => windowSize().width >= 960;
  const activeListing = () => props.instruments().find((i) => i.symbol === props.selectedSymbol());
  const activeInstrument = () => activeListing()?.rule;
  const activeTicker = () => props.tickers()[props.selectedSymbol()];
  const activeDigits = () => Number(activeListing()?.digits ?? "2");
  const quoteStale = () => {
    const t = activeTicker();
    return t !== undefined && isStale(t);
  };

  // Reset limit/TP/SL inputs when switching symbols so prices never leak across instruments.
  let previousSymbol = "";
  effect(() => {
    const sym = props.selectedSymbol();
    if (sym && sym !== previousSymbol) {
      previousSymbol = sym;
      limitPrice.set("");
      takeProfit.set("");
      stopLoss.set("");
    }
  });

  function buildDraftOrder(): PlaceOrder | null {
    const sym = props.selectedSymbol();
    if (!sym) return null;
    const order: PlaceOrder = {
      symbol: sym,
      side: side(),
      orderType: orderType(),
      qty: qty().trim(),
    };
    if (orderType() === "limit") order.price = limitPrice().trim();
    const tp = takeProfit().trim();
    const sl = stopLoss().trim();
    if (tp) order.takeProfit = tp;
    if (sl) order.stopLoss = sl;
    return order;
  }

  const orderValidation = () => {
    const inst = activeInstrument();
    const quote = activeTicker();
    if (!inst) return activeListing() ? "下单需要 UTA 账户管理读取权限以校验品种规格" : "请选择有效品种";
    if (!quote) return "暂无该品种报价，请刷新行情";
    if (props.pendingTrade()) return "存在待核对交易，请先完成核对";
    const draft = buildDraftOrder();
    if (!draft) return "请输入完整下单信息";
    if (!draft.qty) return "请输入委托手数";
    if (draft.orderType === "limit" && !draft.price) return "限价单请输入委托价格";
    try {
      validateOrder(draft, inst, quote);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "下单参数无效";
    }
  };

  const symbolPositions = () => props.positions().filter((p) => p.symbol === props.selectedSymbol());
  const symbolOrders = () => props.openOrders().filter((o) => o.symbol === props.selectedSymbol());

  function fillLimitFromQuote(source: "bid" | "ask") {
    const t = activeTicker();
    if (!t) return;
    limitPrice.set(source === "ask" ? t.ask1 : t.bid1);
  }

  const watchlistSection = () => (
    <View
      testID="watchlist-panel"
      class="rounded-xl border border-border bg-card overflow-hidden"
      style={isWide() ? { width: 236 } : undefined}
    >
      <View class="flex-row items-center justify-between px-3.5 py-2.5 border-b border-border">
        <Text class="text-xs font-semibold text-foreground">账户 CFD 品种</Text>
        <Text class="text-[11px] text-muted-foreground">{props.instruments().length} 个</Text>
      </View>
      <Scroll class="flex-1" contentClass="p-2 gap-1.5">
        <If
          when={props.instruments().length > 0}
          else={
            <View class="p-4 items-center">
              <Text class="text-xs text-muted-foreground">暂无可用 CFD 品种</Text>
            </View>
          }
        >
          <Each of={props.instruments()} key={(i) => i.symbol}>
            {(inst) => {
              const selected = () => inst().symbol === props.selectedSymbol();
              const quote = () => props.tickers()[inst().symbol];
              const d = () => Number(inst().digits || "2");
              const changeNum = () => Number(quote()?.bidOpenPriceChange ?? "0");
              const status = () => enableLabel(inst().rule?.enable);
              return (
                <View
                  testID={`symbol-item-${inst().symbol}`}
                  role="button"
                  accessibilityLabel={`选择品种 ${inst().symbol}`}
                  accessibilityState={{ selected: selected() }}
                  onPress={() => props.onSelectSymbol(inst().symbol)}
                  class="rounded-lg px-3 py-2.5 border cursor-pointer transition-colors"
                  classList={{
                    "bg-primary/10 border-primary/50": selected(),
                    "bg-background/40 border-transparent hover:bg-secondary/60": !selected(),
                  }}
                >
                  <View class="flex-row items-center justify-between gap-2">
                    <Text class="text-sm font-semibold text-foreground">{inst().symbol}</Text>
                    <If
                      when={!!inst().rule && status().tone !== "ok"}
                      else={
                        <Text
                          class="text-[11px] font-medium"
                          style={{ fontVariant: ["tabular-nums"] }}
                          classList={{
                            "text-emerald-500": changeNum() >= 0,
                            "text-rose-500": changeNum() < 0,
                          }}
                        >
                          {formatPercent(quote()?.bidOpenPriceChange)}
                        </Text>
                      }
                    >
                      <View
                        class="px-1.5 py-0.5 rounded"
                        classList={{
                          "bg-amber-500/15": status().tone === "warn",
                          "bg-rose-500/15": status().tone === "danger",
                        }}
                      >
                        <Text
                          class="text-[10px] font-medium"
                          classList={{
                            "text-amber-500": status().tone === "warn",
                            "text-rose-500": status().tone === "danger",
                          }}
                        >
                          {status().text}
                        </Text>
                      </View>
                    </If>
                  </View>
                  <If when={inst().rule}>{rule => <Text class="text-[11px] text-muted-foreground mt-0.5">{symbolSubtitle(rule())}</Text>}</If>
                  <View class="flex-row items-center justify-between mt-2 pt-1.5 border-t border-border/50">
                    <View>
                      <Text class="text-[10px] text-muted-foreground">卖一 Bid</Text>
                      <Text class="text-xs font-semibold text-rose-500" style={{ fontVariant: ["tabular-nums"] }}>
                        {formatFixed(quote()?.bid1, d())}
                      </Text>
                    </View>
                    <View class="items-end">
                      <Text class="text-[10px] text-muted-foreground">买一 Ask</Text>
                      <Text class="text-xs font-semibold text-emerald-500" style={{ fontVariant: ["tabular-nums"] }}>
                        {formatFixed(quote()?.ask1, d())}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            }}
          </Each>
        </If>
      </Scroll>
    </View>
  );

  const centerSection = () => (
    <View class="flex-1 gap-3 min-w-0">
      {/* Quote Header */}
      <View testID="quote-header" class="rounded-xl border border-border bg-card px-4 py-3 gap-2.5">
        <View class="flex-row items-center justify-between flex-wrap gap-3">
          <View class="flex-row items-center gap-2.5">
            <Text testID="active-symbol-title" class="text-lg font-bold text-foreground">
              {props.selectedSymbol() || "未选择品种"}
            </Text>
            <If when={activeInstrument()}>
              {(inst) => {
                const st = () => enableLabel(inst().enable);
                return (
                  <View class="flex-row items-center gap-2">
                    <Text class="text-xs text-muted-foreground">{symbolSubtitle(inst())}</Text>
                    <View
                      testID="symbol-enable-badge"
                      class="px-2 py-0.5 rounded-full"
                      classList={{
                        "bg-emerald-500/15": st().tone === "ok",
                        "bg-amber-500/15": st().tone === "warn",
                        "bg-rose-500/15": st().tone === "danger",
                      }}
                    >
                      <Text
                        class="text-[11px] font-medium"
                        classList={{
                          "text-emerald-500": st().tone === "ok",
                          "text-amber-500": st().tone === "warn",
                          "text-rose-500": st().tone === "danger",
                        }}
                      >
                        {st().text}
                      </Text>
                    </View>
                  </View>
                );
              }}
            </If>
          </View>

          <View class="flex-row items-center gap-2">
            <If when={props.offline() || quoteStale()}>
              <View testID="stale-quote-badge" class="px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/40">
                <Text class="text-xs font-semibold text-amber-500">
                  {props.offline() ? "断网 · 行情已过期" : "报价已过期 · 请刷新"}
                </Text>
              </View>
            </If>
            <Text testID="quote-time-text" class="text-xs text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              报价时间 {formatClockTime(activeTicker()?.quoteTime)}
            </Text>
          </View>
        </View>

        <View class="flex-row items-center flex-wrap gap-5 pt-1 border-t border-border/60">
          <View class="gap-0.5">
            <Text class="text-[11px] text-muted-foreground">卖出价 (Bid1)</Text>
            <Text testID="quote-bid1" class="text-lg font-bold text-rose-500" style={{ fontVariant: ["tabular-nums"] }}>
              {formatFixed(activeTicker()?.bid1, activeDigits())}
            </Text>
          </View>
          <View class="gap-0.5">
            <Text class="text-[11px] text-muted-foreground">买入价 (Ask1)</Text>
            <Text testID="quote-ask1" class="text-lg font-bold text-emerald-500" style={{ fontVariant: ["tabular-nums"] }}>
              {formatFixed(activeTicker()?.ask1, activeDigits())}
            </Text>
          </View>
          <View class="gap-0.5">
            <Text class="text-[11px] text-muted-foreground">点差 (Spread)</Text>
            <Text class="text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              {formatSpread(activeTicker(), activeInstrument())}
            </Text>
          </View>
          <View class="gap-0.5">
            <Text class="text-[11px] text-muted-foreground">24h 最高 / 最低</Text>
            <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              {formatFixed(activeTicker()?.highPrice, activeDigits())} / {formatFixed(activeTicker()?.lowPrice, activeDigits())}
            </Text>
          </View>
          <View class="gap-0.5">
            <Text class="text-[11px] text-muted-foreground">24h 涨跌</Text>
            <Text
              class="text-xs font-semibold"
              style={{ fontVariant: ["tabular-nums"] }}
              classList={{
                "text-emerald-500": Number(activeTicker()?.bidOpenPriceChange ?? "0") >= 0,
                "text-rose-500": Number(activeTicker()?.bidOpenPriceChange ?? "0") < 0,
              }}
            >
              {formatPercent(activeTicker()?.bidOpenPriceChange)}
            </Text>
          </View>
        </View>

        <If when={props.quoteError()}>
          {(err) => (
            <View class="flex-row items-center justify-between rounded-md bg-rose-500/10 border border-rose-500/30 px-3 py-1.5">
              <Text class="text-xs text-rose-500">行情更新异常（保留最后报价）：{err()}</Text>
              <View role="button" onPress={props.onRefreshQuotes} class="px-2 py-0.5 rounded bg-rose-500/20 cursor-pointer">
                <Text class="text-xs font-medium text-rose-500">重试</Text>
              </View>
            </View>
          )}
        </If>
      </View>

      {/* Candlestick Chart */}
      <CandleChart
        symbol={props.selectedSymbol}
        instrument={activeListing}
        ticker={activeTicker}
        candles={props.candles}
        interval={props.interval}
        side={props.candleSide}
        loading={props.candlesLoading}
        error={props.candlesError}
        onIntervalChange={props.onIntervalChange}
        onSideChange={props.onCandleSideChange}
        onRetry={props.onRetryCandles}
      />

      {/* Compact Current-Symbol Positions & Open Orders Strip */}
      <View class="rounded-xl border border-border bg-card overflow-hidden">
        <View class="flex-row items-center justify-between px-3.5 py-2 border-b border-border">
          <View class="flex-row items-center gap-2">
            <View
              testID="market-subtab-positions"
              role="tab"
              accessibilityState={{ selected: bottomTab() === "positions" }}
              onPress={() => bottomTab.set("positions")}
              class="px-2.5 py-1 rounded-md cursor-pointer"
              classList={{
                "bg-primary/15": bottomTab() === "positions",
                "hover:bg-secondary/70": bottomTab() !== "positions",
              }}
            >
              <Text
                class="text-xs font-semibold"
                classList={{
                  "text-primary": bottomTab() === "positions",
                  "text-muted-foreground": bottomTab() !== "positions",
                }}
              >
                本品种持仓 ({symbolPositions().length})
              </Text>
            </View>
            <View
              testID="market-subtab-orders"
              role="tab"
              accessibilityState={{ selected: bottomTab() === "orders" }}
              onPress={() => bottomTab.set("orders")}
              class="px-2.5 py-1 rounded-md cursor-pointer"
              classList={{
                "bg-primary/15": bottomTab() === "orders",
                "hover:bg-secondary/70": bottomTab() !== "orders",
              }}
            >
              <Text
                class="text-xs font-semibold"
                classList={{
                  "text-primary": bottomTab() === "orders",
                  "text-muted-foreground": bottomTab() !== "orders",
                }}
              >
                本品种挂单 ({symbolOrders().length})
              </Text>
            </View>
          </View>
          <View
            role="button"
            onPress={() => props.onNavigateTab(bottomTab() === "positions" ? "account" : "orders")}
            class="px-2 py-1 rounded hover:bg-secondary cursor-pointer"
          >
            <Text class="text-xs text-muted-foreground">
              {bottomTab() === "positions" ? "查看全部持仓 →" : "进入订单页 →"}
            </Text>
          </View>
        </View>

        <View class="p-3 min-h-[84px]">
          <If
            when={bottomTab() === "positions"}
            else={
              <If
                when={symbolOrders().length > 0}
                else={<Text class="text-xs text-muted-foreground py-3 text-center">当前品种暂无挂单</Text>}
              >
                <View class="gap-1.5">
                  <Each of={symbolOrders()} key={(o) => o.orderId}>
                    {(o) => (
                      <View class="flex-row items-center justify-between gap-2 rounded-lg bg-muted/35 px-3 py-2">
                        <View class="flex-row items-center gap-2.5 flex-wrap">
                          <Text class="text-xs font-semibold text-foreground">{o().symbol}</Text>
                          <Text
                            class="text-xs font-semibold"
                            classList={{
                              "text-emerald-500": o().side === "buy",
                              "text-rose-500": o().side === "sell",
                            }}
                          >
                            {o().side === "buy" ? "买入限价" : "卖出限价"}
                          </Text>
                          <Text class="text-xs text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                            {o().qty} 手 @ {o().price}
                          </Text>
                          <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                            {o().orderId} / {o().trxId}
                          </Text>
                        </View>
                        <View
                          testID={`quick-cancel-${o().orderId}`}
                          role="button"
                          accessibilityState={{ disabled: props.pendingTrade() !== null || props.tradeBusy() }}
                          onPress={() => {
                            if (!props.pendingTrade() && !props.tradeBusy()) props.onRequestCancelOrder(o());
                          }}
                          class="px-2.5 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 cursor-pointer"
                          classList={{ "opacity-40": props.pendingTrade() !== null || props.tradeBusy() }}
                        >
                          <Text class="text-xs font-medium text-rose-500">撤单</Text>
                        </View>
                      </View>
                    )}
                  </Each>
                </View>
              </If>
            }
          >
            <If
              when={symbolPositions().length > 0}
              else={<Text class="text-xs text-muted-foreground py-3 text-center">当前品种暂无持仓</Text>}
            >
              <View class="gap-1.5">
                <Each of={symbolPositions()} key={(p) => p.positionId}>
                  {(p) => (
                    <View class="flex-row items-center justify-between gap-2 rounded-lg bg-muted/35 px-3 py-2">
                      <View class="flex-row items-center gap-2.5 flex-wrap">
                        <Text class="text-[11px] font-medium text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          #{p().positionId}
                        </Text>
                        <Text class="text-xs font-semibold text-foreground">{p().symbol}</Text>
                        <Text
                          class="text-xs font-semibold"
                          classList={{
                            "text-emerald-500": p().side === "buy",
                            "text-rose-500": p().side === "sell",
                          }}
                        >
                          {p().side === "buy" ? "多" : "空"} {p().qty} 手
                        </Text>
                        <Text class="text-xs text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          开仓 {p().openPrice}
                        </Text>
                        <Text
                          class="text-xs font-semibold"
                          style={{ fontVariant: ["tabular-nums"] }}
                          classList={{
                            "text-emerald-500": Number(p().unrealizedPnl) >= 0,
                            "text-rose-500": Number(p().unrealizedPnl) < 0,
                          }}
                        >
                          {formatSignedMoney(p().unrealizedPnl)} USD
                        </Text>
                      </View>
                      <View
                        testID={`quick-close-${p().positionId}`}
                        role="button"
                        accessibilityState={{ disabled: props.pendingTrade() !== null || props.tradeBusy() }}
                        onPress={() => {
                          if (!props.pendingTrade() && !props.tradeBusy()) props.onRequestClosePosition(p());
                        }}
                        class="px-2.5 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 cursor-pointer"
                        classList={{ "opacity-40": props.pendingTrade() !== null || props.tradeBusy() }}
                      >
                        <Text class="text-xs font-medium text-amber-500">平仓</Text>
                      </View>
                    </View>
                  )}
                </Each>
              </View>
            </If>
          </If>
        </View>
      </View>
    </View>
  );

  const ticketSection = () => (
    <View
      testID="order-ticket"
      class="rounded-xl border border-border bg-card overflow-hidden"
      style={isWide() ? { width: 316 } : undefined}
    >
      <View class="flex-row items-center justify-between px-4 py-2.5 border-b border-border">
        <Text class="text-xs font-semibold text-foreground">下单面板</Text>
        <Text class="text-xs font-semibold text-primary">{props.selectedSymbol() || "--"}</Text>
      </View>

      <Scroll class="flex-1" contentClass="p-4 gap-3.5">
        {/* Buy / Sell Direction Cards */}
        <View class="flex-row gap-2">
          <View
            testID="side-buy-btn"
            role="button"
            accessibilityLabel="买入方向"
            accessibilityState={{ selected: side() === "buy" }}
            onPress={() => side.set("buy")}
            class="flex-1 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors"
            classList={{
              "bg-emerald-600 border-emerald-500": side() === "buy",
              "bg-background/50 border-border hover:bg-secondary/60": side() !== "buy",
            }}
          >
            <Text
              class="text-xs font-semibold"
              classList={{ "text-white": side() === "buy", "text-emerald-500": side() !== "buy" }}
            >
              买入 / 做多
            </Text>
            <Text
              class="text-sm font-bold mt-0.5"
              style={{ fontVariant: ["tabular-nums"] }}
              classList={{ "text-white": side() === "buy", "text-foreground": side() !== "buy" }}
            >
              {formatFixed(activeTicker()?.ask1, activeDigits())}
            </Text>
          </View>

          <View
            testID="side-sell-btn"
            role="button"
            accessibilityLabel="卖出方向"
            accessibilityState={{ selected: side() === "sell" }}
            onPress={() => side.set("sell")}
            class="flex-1 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors"
            classList={{
              "bg-rose-600 border-rose-500": side() === "sell",
              "bg-background/50 border-border hover:bg-secondary/60": side() !== "sell",
            }}
          >
            <Text
              class="text-xs font-semibold"
              classList={{ "text-white": side() === "sell", "text-rose-500": side() !== "sell" }}
            >
              卖出 / 做空
            </Text>
            <Text
              class="text-sm font-bold mt-0.5"
              style={{ fontVariant: ["tabular-nums"] }}
              classList={{ "text-white": side() === "sell", "text-foreground": side() !== "sell" }}
            >
              {formatFixed(activeTicker()?.bid1, activeDigits())}
            </Text>
          </View>
        </View>

        {/* Order Type Toggle */}
        <View class="flex-row rounded-lg bg-secondary/70 p-1 gap-1">
          <View
            testID="type-market-btn"
            role="button"
            accessibilityLabel="市价单"
            accessibilityState={{ selected: orderType() === "market" }}
            onPress={() => orderType.set("market")}
            class="flex-1 py-1.5 rounded-md items-center cursor-pointer"
            classList={{ "bg-card": orderType() === "market" }}
          >
            <Text
              class="text-xs font-semibold"
              classList={{
                "text-foreground": orderType() === "market",
                "text-muted-foreground": orderType() !== "market",
              }}
            >
              市价单
            </Text>
          </View>
          <View
            testID="type-limit-btn"
            role="button"
            accessibilityLabel="限价单"
            accessibilityState={{ selected: orderType() === "limit" }}
            onPress={() => {
              orderType.set("limit");
              if (!limitPrice().trim()) {
                fillLimitFromQuote(side() === "buy" ? "bid" : "ask");
              }
            }}
            class="flex-1 py-1.5 rounded-md items-center cursor-pointer"
            classList={{ "bg-card": orderType() === "limit" }}
          >
            <Text
              class="text-xs font-semibold"
              classList={{
                "text-foreground": orderType() === "limit",
                "text-muted-foreground": orderType() !== "limit",
              }}
            >
              限价单
            </Text>
          </View>
        </View>

        {/* Limit Price Input */}
        <If when={orderType() === "limit"}>
          <View class="gap-1.5">
            <View class="flex-row items-center justify-between">
              <Text class="text-xs font-medium text-foreground">委托价格</Text>
              <If when={activeInstrument()}>
                {(inst) => (
                  <Text class="text-[11px] text-muted-foreground">最小变动 {inst().tickSize}</Text>
                )}
              </If>
            </View>
            <Input
              testID="order-price-input"
              value={limitPrice()}
              onChange={(e) => limitPrice.set(e.value)}
              placeholder="输入限价价格"
              keyboardType="decimal-pad"
              class="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
              style={{ fontVariant: ["tabular-nums"] }}
            />
            <View class="flex-row gap-1.5">
              <View
                role="button"
                onPress={() => fillLimitFromQuote("bid")}
                class="flex-1 py-1 rounded border border-border bg-secondary/50 hover:bg-secondary items-center cursor-pointer"
              >
                <Text class="text-[11px] text-muted-foreground">卖一 {formatFixed(activeTicker()?.bid1, activeDigits())}</Text>
              </View>
              <View
                role="button"
                onPress={() => fillLimitFromQuote("ask")}
                class="flex-1 py-1 rounded border border-border bg-secondary/50 hover:bg-secondary items-center cursor-pointer"
              >
                <Text class="text-[11px] text-muted-foreground">买一 {formatFixed(activeTicker()?.ask1, activeDigits())}</Text>
              </View>
            </View>
          </View>
        </If>

        {/* Quantity Input */}
        <View class="gap-1.5">
          <View class="flex-row items-center justify-between">
            <Text class="text-xs font-medium text-foreground">委托手数 (Lots)</Text>
            <If when={activeInstrument()}>
              {(inst) => (
                <Text class="text-[11px] text-muted-foreground">
                  {inst().minVolume}–{inst().maxVolume} · 步长 {inst().stepVolume}
                </Text>
              )}
            </If>
          </View>
          <View class="flex-row items-center gap-1.5">
            <View
              testID="qty-dec-btn"
              role="button"
              accessibilityLabel="减少手数"
              onPress={() => {
                const inst = activeInstrument();
                if (inst) qty.set(stepDecimal(qty(), inst.stepVolume, -1, inst.minVolume, inst.maxVolume));
              }}
              class="w-9 h-9 rounded-md border border-input bg-secondary/60 hover:bg-secondary items-center justify-center cursor-pointer"
            >
              <Text class="text-sm font-bold text-foreground">−</Text>
            </View>
            <Input
              testID="order-qty-input"
              value={qty()}
              onChange={(e) => qty.set(e.value)}
              placeholder="0.10"
              keyboardType="decimal-pad"
              class="flex-1 h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
              style={{ fontVariant: ["tabular-nums"] }}
            />
            <View
              testID="qty-inc-btn"
              role="button"
              accessibilityLabel="增加手数"
              onPress={() => {
                const inst = activeInstrument();
                if (inst) qty.set(stepDecimal(qty(), inst.stepVolume, 1, inst.minVolume, inst.maxVolume));
              }}
              class="w-9 h-9 rounded-md border border-input bg-secondary/60 hover:bg-secondary items-center justify-center cursor-pointer"
            >
              <Text class="text-sm font-bold text-foreground">+</Text>
            </View>
          </View>
          <View class="flex-row gap-1.5">
            {LOT_PRESETS.map((preset) => (
              <View
                testID={`lot-preset-${preset}`}
                role="button"
                onPress={() => qty.set(preset)}
                class="flex-1 py-1 rounded border border-border bg-secondary/40 hover:bg-secondary items-center cursor-pointer"
                classList={{ "border-primary bg-primary/10": qty() === preset }}
              >
                <Text class="text-[11px] font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {preset}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Optional TP / SL */}
        <View class="gap-2 pt-2 border-t border-border/60">
          <View class="flex-row items-center justify-between">
            <Text class="text-xs font-medium text-foreground">止盈 / 止损（选填）</Text>
            <If when={activeInstrument()}>
              {(inst) => (
                <Text class="text-[11px] text-muted-foreground">最小距离 {inst().stopLevel} 点</Text>
              )}
            </If>
          </View>
          <View class="flex-row gap-2">
            <View class="flex-1 gap-1">
              <Text class="text-[11px] text-muted-foreground">止盈 (TP)</Text>
              <Input
                testID="order-tp-input"
                value={takeProfit()}
                onChange={(e) => takeProfit.set(e.value)}
                placeholder="可选"
                keyboardType="decimal-pad"
                class="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                style={{ fontVariant: ["tabular-nums"] }}
              />
            </View>
            <View class="flex-1 gap-1">
              <Text class="text-[11px] text-muted-foreground">止损 (SL)</Text>
              <Input
                testID="order-sl-input"
                value={stopLoss()}
                onChange={(e) => stopLoss.set(e.value)}
                placeholder="可选"
                keyboardType="decimal-pad"
                class="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                style={{ fontVariant: ["tabular-nums"] }}
              />
            </View>
          </View>
        </View>

        {/* Margin Context */}
        <View class="rounded-lg bg-muted/40 border border-border/70 px-3 py-2.5 gap-1.5">
          <View class="flex-row items-center justify-between">
            <Text class="text-xs text-muted-foreground">可用保证金</Text>
            <Text testID="ticket-margin-free" class="text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              {props.funds() ? `${formatMoney(props.funds()!.marginFree)} ${props.funds()!.currency}` : "--"}
            </Text>
          </View>
          <View class="flex-row items-center justify-between">
            <Text class="text-xs text-muted-foreground">合约乘数</Text>
            <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              {activeInstrument()?.contractSize ?? "--"}
            </Text>
          </View>
        </View>

        {/* Validation Hint */}
        <If when={orderValidation()}>
          {(msg) => (
            <View testID="order-validation-error" class="rounded-md bg-amber-500/10 border border-amber-500/30 px-3 py-2">
              <Text class="text-xs text-amber-500">{msg()}</Text>
            </View>
          )}
        </If>

        {/* Primary Submit Button */}
        <View
          testID="submit-order-btn"
          role="button"
          accessibilityLabel={side() === "buy" ? "提交买单" : "提交卖单"}
          accessibilityState={{ disabled: orderValidation() !== null || props.tradeBusy() }}
          onPress={() => {
            if (orderValidation() !== null || props.tradeBusy()) return;
            const draft = buildDraftOrder();
            if (draft) props.onRequestOrderConfirm(draft);
          }}
          class="h-10 rounded-lg items-center justify-center cursor-pointer transition-colors"
          classList={{
            "bg-emerald-600 hover:bg-emerald-500": side() === "buy",
            "bg-rose-600 hover:bg-rose-500": side() === "sell",
            "opacity-45": orderValidation() !== null || props.tradeBusy(),
          }}
        >
          <Text class="text-sm font-semibold text-white">
            {side() === "buy"
              ? orderType() === "market" ? "市价买入" : "提交限价买单"
              : orderType() === "market" ? "市价卖出" : "提交限价卖单"}
          </Text>
        </View>
      </Scroll>
    </View>
  );

  return (
    <If
      when={isWide()}
      else={
        <Scroll class="flex-1" contentClass="p-3 gap-3">
          {watchlistSection()}
          {centerSection()}
          {ticketSection()}
        </Scroll>
      }
    >
      <View class="flex-1 flex-row gap-3 p-3 min-h-0">
        {watchlistSection()}
        {centerSection()}
        {ticketSection()}
      </View>
    </If>
  );
}
