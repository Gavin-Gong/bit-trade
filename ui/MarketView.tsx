import { t as translate } from "nsh/i18n";
import { effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Dialog, Input, ResizablePanel, ResizablePanelGroup } from "nsh/base";
import { isStale, validateOrder, validateProtection } from "../cfd/model";
import type { Candle, Funds, MarketListing, Interval, Order, PlaceOrder, Position, Side, Ticker } from "../cfd/model";
import { initialViewport } from "./chartHistory";
import type { CfdSession } from "../cfd";
import { ClosedTrades } from "./ClosedTrades";
import { CandleChart } from "./CandleChart";
import type { ProtectionDraft } from "./CandleChart";
import {
  categorizeSymbol,
  enableLabel,
  formatClockTime,
  formatFixed,
  formatMoney,
  formatPercent,
  formatSignedMoney,
  formatSpread,
  stepDecimal,
  SYMBOL_CATEGORIES,
  symbolSubtitle,
} from "./format";
import type { SymbolCategory } from "./format";
import { LucideIcon } from "./Icons";
import { DEFAULT_PANELS } from "./settings";
import type { MarketPanels } from "./settings";

export interface MarketViewProps {
  session: CfdSession;
  panels?: () => MarketPanels;
  widths: () => { list: number; ticket: number };
  activityHeight: () => number;
  onActivityResize: (height: number) => void;
  onResize: (list: number, ticket: number) => void;
  favorites: () => string[];
  onToggleFavorite: (symbol: string) => void;
  positionsError: () => string | null;
  openError: () => string | null;
  onRefreshActivity: () => void;
  instruments: () => MarketListing[];
  watchlist: () => MarketListing[];
  selectedCategory: () => SymbolCategory;
  selectedSymbol: () => string;
  tickers: () => Record<string, Ticker>;
  candles: () => Candle[];
  interval: () => Interval;
  candlesLoading: () => boolean;
  candlesError: () => string | null;
  fullscreen: () => boolean;
  onFullscreen: (value: boolean) => void;
  onNotice: (message: string) => void;
  paging: () => boolean;
  pageError: () => string | null;
  exhausted: () => boolean;
  onOlder: () => void;
  quoteError: () => string | null;
  offline: () => boolean;
  funds: () => Funds | null;
  positions: () => Position[];
  openOrders: () => Order[];
  tradeBusy: () => boolean;
  onSelectCategory: (category: SymbolCategory) => void;
  onSelectSymbol: (symbol: string) => void;
  onIntervalChange: (interval: Interval) => void;
  onRetryCandles: () => void;
  onRefreshQuotes: () => void;
  onRequestOrderConfirm: (order: PlaceOrder) => void;
  onRequestProtectionConfirm: (draft: ProtectionDraft) => void;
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
  const bottomTab = signal<"positions" | "orders" | "closed">("positions");
  const collapsed = signal(false);
  const currentOnly = signal(false);

  const viewport = signal(initialViewport);
  const picker = signal(false), search = signal(""), pickerCategory = signal<SymbolCategory | "all">("all");
  effect(() => {
    props.selectedSymbol(); props.interval();
    viewport.set(initialViewport);
  });
  const isWide = () => windowSize().width >= 960;
  const activeListing = () => props.instruments().find((i) => i.symbol === props.selectedSymbol());
  const activeInstrument = () => activeListing()?.rule;
  const activeTicker = () => props.tickers()[props.selectedSymbol()];
  const activeDigits = () => Number(activeListing()?.digits ?? "2");
  const quoteStale = () => {
    const t = activeTicker();
    return t !== undefined && isStale(t);
  };

  const filteredWatchlist = (inPicker: boolean) => {
    const cat = inPicker ? pickerCategory() : props.selectedCategory();
    const term = inPicker ? search().trim().toLowerCase() : "";
    return props.watchlist().filter(item => (cat === "all" || (cat === "favorites" && props.favorites().includes(item.symbol)) || categorizeSymbol(item.symbol, item.rule?.symbolCategory) === cat) &&
      (!term || (item.symbol + " " + symbolSubtitle(item.rule ?? item.symbol)).toLowerCase().includes(term)));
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
    if (!activeListing()) return translate("market.selectValid");
    if (!quote) return translate("market.refreshMissing");
    const draft = buildDraftOrder();
    if (!draft) return translate("order.incomplete");
    if (!draft.qty) return translate("order.enterQty");
    if (draft.orderType === "limit" && !draft.price) return translate("order.enterLimit");
    try {
      validateOrder(draft, inst, quote);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : translate("order.invalid");
    }
  };

  const symbolPositions = () => props.positions().filter((p) => !currentOnly() || p.symbol === props.selectedSymbol());
  const symbolOrders = () => props.openOrders().filter((o) => o.symbol === props.selectedSymbol());

  function fillLimitFromQuote(source: "bid" | "ask") {
    const t = activeTicker();
    if (!t) return;
    limitPrice.set(source === "ask" ? t.ask1 : t.bid1);
  }

  const panels = () => props.panels?.() ?? DEFAULT_PANELS;
  const showList = () => panels().list;
  const showChart = () => panels().chart;
  const showOrder = () => panels().order;
  const showPositions = () => panels().positions;
  const showCenter = () => showChart() || showPositions();

  // Left Pane: Categorized Flat Watchlist (no card framing, no bid/ask dual rows)
  const watchlistSection = (inPicker = false, standalone = false) => (
    <View
      testID={inPicker ? "picker-list" : "watchlist-panel"}
      class="bg-background"
      classList={{
        "border-r border-border": !inPicker && !standalone && isWide(),
        "border-b border-border": !inPicker && !standalone && !isWide(),
      }}
      style={inPicker || standalone || isWide() ? { flex: 1 } : { height: 210 }}
    >
      {/* Category Tabs */}
      <View role="tablist" class="flex-row flex-wrap items-center border-b border-border px-1">
        <Each of={inPicker ? [{ id: "all" as const, label: "common.all" }, ...SYMBOL_CATEGORIES] : SYMBOL_CATEGORIES} key={(c) => c.id}>
          {(cat) => {
            const active = () => (inPicker ? pickerCategory() : props.selectedCategory()) === cat().id;
            return (
              <View
                testID={`${inPicker ? "picker" : "watchlist"}-cat-${cat().id}`}
                role="tab"
                accessibilityLabel={translate("market.categoryLabel", { category: translate(cat().label) })}
                accessibilityState={{ selected: active() }}
                onPress={() => {
                  const category = cat().id;
                  if (inPicker) pickerCategory.set(category);
                  else if (category !== "all") props.onSelectCategory(category);
                }}
                class="grow shrink-0 items-center px-1 py-2 border-b-2 cursor-pointer transition-colors"
                classList={{
                  "border-primary": active(),
                  "border-transparent hover:bg-secondary/40": !active(),
                }}
              >
                <Text
                  class="text-[11px] font-semibold"
                  classList={{
                    "text-foreground": active(),
                    "text-muted-foreground": !active(),
                  }}
                >
                  {translate(cat().label)}
                </Text>
              </View>
            );
          }}
        </Each>
      </View>

      {/* Flat Symbol Rows */}
      <Scroll class="flex-1">
        <If
          when={filteredWatchlist(inPicker).length > 0}
          else={
            <View class="py-8 px-3 items-center">
              <Text class="text-[11px] text-muted-foreground">{props.selectedCategory() === "favorites" ? translate("market.addFavorite") : translate("market.emptyCategory")}</Text>
            </View>
          }
        >
          <Each of={filteredWatchlist(inPicker)} key={(i) => i.symbol}>
            {(inst) => {
              const selected = () => inst().symbol === props.selectedSymbol();
              const quote = () => props.tickers()[inst().symbol];
              const d = () => Number(inst().digits || "2");
              const changeNum = () => Number(quote()?.bidOpenPriceChange ?? "0");
              const status = () => enableLabel(inst().rule?.enable);
              return (
                <View
                  testID={`${inPicker ? "picker" : "symbol"}-item-${inst().symbol}`}
                  role="button"
                  accessibilityLabel={translate("market.selectNamed", { symbol: inst().symbol })}
                  accessibilityState={{ selected: selected() }}
                  onPress={() => {
                    if (inPicker) {
                      picker.set(false);
                      const category = categorizeSymbol(inst().symbol, inst().rule?.symbolCategory);
                      if (category) props.onSelectCategory(category);
                    }
                    props.onSelectSymbol(inst().symbol);
                  }}
                  class="flex-row items-center justify-between gap-2 px-2.5 py-2 border-b border-border/40 border-l-2 cursor-pointer transition-colors"
                  classList={{
                    "border-l-primary bg-primary/10": selected(),
                    "border-l-transparent hover:bg-secondary/40": !selected(),
                  }}
                >
                  <View class="min-w-0 flex-1">
                    <Text class="text-xs font-semibold text-foreground">{inst().symbol}</Text>
                    <Text class="text-[10px] text-muted-foreground">
                      {symbolSubtitle(inst().rule ?? inst().symbol)}
                    </Text>
                  </View>

                  <View class="items-end">
                    <Text class="text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                      {formatFixed(quote()?.bid1, d())}
                    </Text>
                    <If
                      when={!!inst().rule && status().tone !== "ok"}
                      else={
                        <Text
                          class="text-[10px] font-medium"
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
                      <Text
                        class="text-[10px] font-medium"
                        classList={{
                          "text-amber-500": status().tone === "warn",
                          "text-rose-500": status().tone === "danger",
                        }}
                      >
                        {status().text}
                      </Text>
                    </If>
                  </View>
                </View>
              );
            }}
          </Each>
        </If>
      </Scroll>
    </View>
  );

  const chartSection = () => (
    <View class="flex-1 min-w-0 min-h-0">
      {/* Compact Flat Quote Header */}
      <View testID="quote-header" class="px-3 py-1.5 border-b border-border gap-1">
        <View class="flex-row items-center justify-between flex-wrap gap-3">
          <View class="flex-row items-center flex-wrap gap-3">
            {/* Symbol Identity */}
            <View class="flex-row items-center gap-1.5">
              <View testID="chart-symbol-picker" role="button" accessibilityLabel={translate("market.selectQuote")} onPress={() => { search.set(""); pickerCategory.set("all"); picker.set(true); }} class="flex-row items-center gap-1.5 cursor-pointer">
              <Text testID="active-symbol-title" class="text-sm font-bold text-foreground">
                {props.selectedSymbol() || translate("market.unselected")}
              </Text>
              <Text class="text-xs text-muted-foreground">▾</Text>
              </View>
              <If when={activeListing()}>
                <View testID="favorite-toggle" role="checkbox" accessibilityLabel={translate("market.favorite")}
                  accessibilityState={{ checked: props.favorites().includes(props.selectedSymbol()) }}
                  onPress={() => props.onToggleFavorite(props.selectedSymbol())} class="px-1 cursor-pointer">
                  <Text class="text-base" classList={{ "text-amber-500": props.favorites().includes(props.selectedSymbol()), "text-muted-foreground": !props.favorites().includes(props.selectedSymbol()) }}>
                    {props.favorites().includes(props.selectedSymbol()) ? "★" : "☆"}
                  </Text>
                </View>
              </If>
              <If when={activeInstrument()?.enable === "2" ? undefined : activeInstrument()}>
                {(inst) => {
                  const st = () => enableLabel(inst().enable);
                  return (
                    <View
                      testID="symbol-enable-badge"
                      class="px-1.5 py-0.5 rounded"
                      classList={{
                        "bg-emerald-500/15": st().tone === "ok",
                        "bg-amber-500/15": st().tone === "warn",
                        "bg-rose-500/15": st().tone === "danger",
                      }}
                    >
                      <Text
                        class="text-[10px] font-medium"
                        classList={{
                          "text-emerald-500": st().tone === "ok",
                          "text-amber-500": st().tone === "warn",
                          "text-rose-500": st().tone === "danger",
                        }}
                      >
                        {st().text}
                      </Text>
                    </View>
                  );
                }}
              </If>
            </View>

            <View class="w-px h-5 bg-border/70" />

            {/* Live Quote Metrics */}
            <View class="flex-row items-center flex-wrap gap-4">
              <View>
                <Text class="text-[10px] text-muted-foreground">{translate("quote.bid")}</Text>
                <Text testID="quote-bid1" class="text-sm font-bold text-rose-500" style={{ fontVariant: ["tabular-nums"] }}>
                  {formatFixed(activeTicker()?.bid1, activeDigits())}
                </Text>
              </View>
              <View>
                <Text class="text-[10px] text-muted-foreground">{translate("quote.ask")}</Text>
                <Text testID="quote-ask1" class="text-sm font-bold text-emerald-500" style={{ fontVariant: ["tabular-nums"] }}>
                  {formatFixed(activeTicker()?.ask1, activeDigits())}
                </Text>
              </View>
              <View>
                <Text class="text-[10px] text-muted-foreground">{translate("quote.spread")}</Text>
                <Text class="text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {formatSpread(activeTicker(), activeInstrument())}
                </Text>
              </View>
              <View>
                <Text class="text-[10px] text-muted-foreground">{translate("quote.highLow")}</Text>
                <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {formatFixed(activeTicker()?.highPrice, activeDigits())} / {formatFixed(activeTicker()?.lowPrice, activeDigits())}
                </Text>
              </View>
              <View>
                <Text class="text-[10px] text-muted-foreground">{translate("quote.change")}</Text>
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
          </View>

          <View class="flex-row items-center gap-2">
            <If when={props.offline() || quoteStale()}>
              <View testID="stale-quote-badge" class="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35">
                <Text class="text-[11px] font-semibold text-amber-500">
                  {props.offline() ? translate("quote.offline") : translate("quote.stale")}
                </Text>
              </View>
            </If>
            <Text testID="quote-time-text" class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              {formatClockTime(activeTicker()?.quoteTime)}
            </Text>
          </View>
        </View>

        <If when={props.quoteError()}>
          {(err) => (
            <View class="flex-row items-center justify-between rounded bg-rose-500/10 px-2.5 py-1">
              <Text class="text-[11px] text-rose-500">{translate("quote.error", { error: err() })}</Text>
              <View
                role="button"
                tooltip={translate("quote.retry")}
                accessibilityLabel={translate("quote.retry")}
                onPress={props.onRefreshQuotes}
                class="w-5 h-5 rounded items-center justify-center hover:bg-rose-500/20 cursor-pointer"
              >
                <LucideIcon name="refresh-cw" size={12} tone="rose" />
              </View>
            </View>
          )}
        </If>
      </View>

      {/* Flush Candlestick Chart */}
      <CandleChart
        symbol={props.selectedSymbol}
        instrument={activeListing}
        ticker={activeTicker}
        candles={props.candles}
        interval={props.interval}
        loading={props.candlesLoading}
        error={props.candlesError}
        viewport={viewport} setViewport={v => viewport.set(v)}
        positions={() => props.positions().filter(p => p.symbol === props.selectedSymbol())} qty={qty} setQty={value => qty.set(value)}
        fullscreen={props.fullscreen} onFullscreen={props.onFullscreen}
        paging={props.paging} pageError={props.pageError} exhausted={props.exhausted} onOlder={props.onOlder}
        snapPrice={value => {
          const step = Number(activeInstrument()?.tickSize);
          return (step > 0 ? Math.round(value / step) * step : value).toFixed(activeDigits());
        }}
        onTrade={(direction, price) => {
          if (props.tradeBusy()) return;
          if (props.offline()) return props.onNotice(translate("trade.offlineOrder"));
          const quote = activeTicker();
          if (!quote) return props.onNotice(translate("trade.noQuote"));
          const order: PlaceOrder = { symbol: props.selectedSymbol(), qty: qty().trim(), side: direction, orderType: price ? "limit" : "market", ...(price ? { price } : {}) };
          try { validateOrder(order, activeInstrument(), quote); props.onRequestOrderConfirm(order); }
          catch (e) { props.onNotice(e instanceof Error ? e.message : translate("order.invalid")); }
        }}
        onProtect={(draft) => {
          if (props.tradeBusy()) return;
          if (props.offline()) return props.onNotice(translate("protection.offline"));
          const quote = activeTicker();
          if (!quote) return props.onNotice(translate("trade.noQuote"));
          const protection = draft.kind === "tp" ? { takeProfit: draft.price } : { stopLoss: draft.price };
          try {
            validateProtection(draft.position, protection, activeInstrument(), quote);
            props.onRequestProtectionConfirm(draft);
          } catch (e) {
            props.onNotice(e instanceof Error ? e.message : translate("protection.invalid"));
          }
        }}
        onClosePosition={(pos) => {
          if (props.tradeBusy()) return;
          props.onRequestClosePosition(pos);
        }}
        onIntervalChange={props.onIntervalChange}
        onRetry={props.onRetryCandles}
      />

    </View>
  );

  const activitySection = (standalone = false) => {
    const isCollapsed = () => !standalone && collapsed();
    return (
      <View testID="activity-panel" class="flex-1 min-h-0 bg-background">
        <View class="flex-row items-center justify-between flex-wrap px-2 border-b border-border/60">
          <View role="tablist" class="flex-row items-center gap-2">
            {([["positions", "activity.positions"], ["orders", "activity.orders"], ["closed", "activity.closed"]] as const).map(([id, label]) => (
              <View testID={`market-subtab-${id}`} role="tab" accessibilityState={{ selected: bottomTab() === id }}
                onPress={() => { bottomTab.set(id); collapsed.set(false); if (id !== "closed") props.onRefreshActivity(); }}
                class="py-2 border-b-2 cursor-pointer" classList={{ "border-primary": bottomTab() === id, "border-transparent": bottomTab() !== id }}>
                <Text class="text-[11px] font-semibold" classList={{ "text-foreground": bottomTab() === id, "text-muted-foreground": bottomTab() !== id }}>{translate(label)}</Text>
              </View>
            ))}
          </View>
          <View class="flex-row items-center gap-2">
            <If when={bottomTab() !== "orders"} else={<Text class="text-[11px] text-muted-foreground">{props.selectedSymbol()}</Text>}>
              <View testID="activity-current-only" role="checkbox" accessibilityState={{ checked: currentOnly() }}
                onPress={() => currentOnly.update(v => !v)} class="p-1 cursor-pointer">
                <Text class="text-[11px]" classList={{ "text-primary": currentOnly(), "text-muted-foreground": !currentOnly() }}>{currentOnly() ? "☑" : "☐"}{" "}{translate("activity.symbolOnly")}</Text>
              </View>
            </If>
            <View role="button" accessibilityLabel={translate("activity.orderHistory")} tooltip={translate("activity.orderHistory")} onPress={() => props.onNavigateTab("orders")} class="p-1 cursor-pointer">
              <LucideIcon name="arrow-up-right" size={13} tone="muted" />
            </View>
            <If when={!standalone}>
              <View testID="activity-collapse" role="button" accessibilityLabel={collapsed() ? translate("activity.expand") : translate("activity.collapse")}
                accessibilityState={{ expanded: !collapsed() }} onPress={() => collapsed.update(v => !v)}
                class="w-6 h-6 items-center justify-center rounded hover:bg-secondary cursor-pointer">
                <LucideIcon name={collapsed() ? "chevron-up" : "chevron-down"} size={14} tone="muted" />
              </View>
            </If>
          </View>
        </View>
        <If when={!isCollapsed()}><View testID="activity-content" class="flex-1 min-h-0">
          <If when={bottomTab() === "closed"}><ClosedTrades session={props.session} symbol={() => currentOnly() ? props.selectedSymbol() : undefined} /></If>
          <If when={bottomTab() !== "closed"}>
          <If when={bottomTab() === "positions" ? props.positionsError() : props.openError()}>
            {err => <Text class="text-[11px] text-rose-500 px-3">{err()}</Text>}
          </If>
          <If
            when={bottomTab() === "positions"}
            else={
              <If
                when={symbolOrders().length > 0}
                else={<Text class="text-[11px] text-muted-foreground py-5 text-center">{props.openError() ? "" : translate("orders.noneOpen")}</Text>}
              >
                <Scroll class="flex-1">
                  <Each of={symbolOrders()} key={(o) => o.orderId}>
                    {(o) => (
                      <View class="flex-row items-center justify-between gap-2 px-3 py-1.5 border-b border-border/40 hover:bg-secondary/30">
                        <View class="flex-row items-center gap-2.5 flex-wrap">
                          <Text class="text-xs font-semibold text-foreground">{o().symbol}</Text>
                          <Text
                            class="text-xs font-semibold"
                            classList={{
                              "text-emerald-500": o().side === "buy",
                              "text-rose-500": o().side === "sell",
                            }}
                          >
                            {o().side === "buy" ? translate("order.buyLimit") : translate("order.sellLimit")}
                          </Text>
                          <Text class="text-xs text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                            {o().qty}{" "}{translate("order.lotsAt")}{" "}{o().price}
                          </Text>
                          <Text class="text-[10px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                            {o().orderId} / {o().trxId}
                          </Text>
                        </View>
                        <View
                          testID={`quick-cancel-${o().orderId}`}
                          role="button"
                          tooltip={translate("cancel.open")}
                          accessibilityLabel={translate("cancel.byId", { orderId: o().orderId })}
                          accessibilityState={{ disabled: props.tradeBusy() }}
                          onPress={() => {
                            if (!props.tradeBusy()) props.onRequestCancelOrder(o());
                          }}
                          class="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 cursor-pointer"
                          classList={{ "opacity-40": props.tradeBusy() }}
                        >
                          <Text class="text-[11px] font-medium text-rose-500">{translate("cancel.action")}</Text>
                        </View>
                      </View>
                    )}
                  </Each>
                </Scroll>
              </If>
            }
          >
            <If
              when={symbolPositions().length > 0}
              else={<Text class="text-[11px] text-muted-foreground py-5 text-center">{props.positionsError() ? "" : currentOnly() ? translate("position.noneForSymbol") : translate("position.none")}</Text>}
            >
              <Scroll class="flex-1">
                <Each of={symbolPositions()} key={(p) => p.positionId}>
                  {(p) => (
                    <View class="flex-row items-center justify-between gap-2 px-3 py-1.5 border-b border-border/40 hover:bg-secondary/30">
                      <View class="flex-row items-center gap-2.5 flex-wrap">
                        <Text class="text-[10px] font-medium text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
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
                          {p().side === "buy" ? translate("position.long") : translate("position.short")} {p().qty}{" "}{translate("unit.lots")}
                        </Text>
                        <Text class="text-xs text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          {translate("position.entry")}{" "}{p().openPrice}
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
                        tooltip={translate("close.market")}
                        accessibilityLabel={translate("position.closeById", { positionId: p().positionId })}
                        accessibilityState={{ disabled: props.tradeBusy() }}
                        onPress={() => {
                          if (!props.tradeBusy()) props.onRequestClosePosition(p());
                        }}
                        class="px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 cursor-pointer"
                        classList={{ "opacity-40": props.tradeBusy() }}
                      >
                        <Text class="text-[11px] font-medium text-amber-500">{translate("position.close")}</Text>
                      </View>
                    </View>
                  )}
                </Each>
              </Scroll>
            </If>
          </If>
          </If>
        </View></If>
      </View>
    );
  };

  const centerSection = () => (
    <View class="min-h-0 min-w-0" style={isWide() ? { flex: 1 } : { height: Math.max(showChart() ? 560 : 280, windowSize().height - 40) }}>
      <If when={showChart() && showPositions()}>
        <ResizablePanelGroup axis="vertical" disabled={collapsed()} handleAccessibilityLabel={translate("activity.resize")}
          handleClass="bg-border group-hover:bg-primary" handleThumbClass="h-5 w-[3px] rounded-full bg-muted-foreground">
          <ResizablePanel minSize={360}>{chartSection()}</ResizablePanel>
          <ResizablePanel fixed size={collapsed() ? 34 : props.activityHeight()} minSize={collapsed() ? 34 : 90}
            maxSize={collapsed() ? 34 : undefined} onResize={e => { if (!collapsed()) props.onActivityResize(e.size); }}>
            {activitySection(false)}
          </ResizablePanel>
        </ResizablePanelGroup>
      </If>
      <If when={showChart() && !showPositions()}>{chartSection()}</If>
      <If when={!showChart() && showPositions()}>{activitySection(true)}</If>
    </View>
  );

  // Right Pane: Flat Compact Order Ticket (no outer card, no inner sub-card)
  const ticketSection = (standalone = false) => (
    <View
      testID="order-ticket"
      class="bg-background"
      classList={{
        "border-l border-border": !standalone && isWide(),
        "border-t border-border": !standalone && !isWide(),
      }}
      style={standalone || isWide() ? { flex: 1 } : undefined}
    >
      <View class="flex-row items-center justify-between px-3 py-2 border-b border-border">
        <Text class="text-xs font-semibold text-foreground">{translate("order.ticket")}</Text>
        <Text class="text-xs font-semibold text-primary">{props.selectedSymbol() || "--"}</Text>
      </View>

      <Scroll class="flex-1" contentClass="p-3 gap-2.5">
        {/* Buy / Sell Direction Toggle */}
        <View class="flex-row gap-1.5">
          <View
            testID="side-buy-btn"
            role="button"
            accessibilityLabel={translate("order.buySide")}
            accessibilityState={{ selected: side() === "buy" }}
            onPress={() => side.set("buy")}
            class="flex-1 rounded-md border px-2.5 py-2 cursor-pointer transition-colors"
            classList={{
              "bg-emerald-600 border-emerald-500": side() === "buy",
              "bg-secondary/40 border-border hover:bg-secondary": side() !== "buy",
            }}
          >
            <Text
              class="text-[11px] font-semibold"
              classList={{ "text-white": side() === "buy", "text-emerald-500": side() !== "buy" }}
            >
              {translate("order.buyLong")}
            </Text>
            <Text
              class="text-xs font-bold mt-0.5"
              style={{ fontVariant: ["tabular-nums"] }}
              classList={{ "text-white": side() === "buy", "text-foreground": side() !== "buy" }}
            >
              {formatFixed(activeTicker()?.ask1, activeDigits())}
            </Text>
          </View>

          <View
            testID="side-sell-btn"
            role="button"
            accessibilityLabel={translate("order.sellSide")}
            accessibilityState={{ selected: side() === "sell" }}
            onPress={() => side.set("sell")}
            class="flex-1 rounded-md border px-2.5 py-2 cursor-pointer transition-colors"
            classList={{
              "bg-rose-600 border-rose-500": side() === "sell",
              "bg-secondary/40 border-border hover:bg-secondary": side() !== "sell",
            }}
          >
            <Text
              class="text-[11px] font-semibold"
              classList={{ "text-white": side() === "sell", "text-rose-500": side() !== "sell" }}
            >
              {translate("order.sellShort")}
            </Text>
            <Text
              class="text-xs font-bold mt-0.5"
              style={{ fontVariant: ["tabular-nums"] }}
              classList={{ "text-white": side() === "sell", "text-foreground": side() !== "sell" }}
            >
              {formatFixed(activeTicker()?.bid1, activeDigits())}
            </Text>
          </View>
        </View>

        {/* Order Type Toggle */}
        <View class="flex-row rounded-md bg-secondary/70 p-0.5 gap-0.5">
          <View
            testID="type-market-btn"
            role="button"
            accessibilityLabel={translate("order.market")}
            accessibilityState={{ selected: orderType() === "market" }}
            onPress={() => orderType.set("market")}
            class="flex-1 py-1 rounded-[5px] items-center cursor-pointer"
            classList={{ "bg-background": orderType() === "market" }}
          >
            <Text
              class="text-[11px] font-semibold"
              classList={{
                "text-foreground": orderType() === "market",
                "text-muted-foreground": orderType() !== "market",
              }}
            >
              {translate("order.market")}
            </Text>
          </View>
          <View
            testID="type-limit-btn"
            role="button"
            accessibilityLabel={translate("order.limit")}
            accessibilityState={{ selected: orderType() === "limit" }}
            onPress={() => {
              orderType.set("limit");
              if (!limitPrice().trim()) {
                fillLimitFromQuote(side() === "buy" ? "bid" : "ask");
              }
            }}
            class="flex-1 py-1 rounded-[5px] items-center cursor-pointer"
            classList={{ "bg-background": orderType() === "limit" }}
          >
            <Text
              class="text-[11px] font-semibold"
              classList={{
                "text-foreground": orderType() === "limit",
                "text-muted-foreground": orderType() !== "limit",
              }}
            >
              {translate("order.limit")}
            </Text>
          </View>
        </View>

        {/* Limit Price Input */}
        <If when={orderType() === "limit"}>
          <View class="gap-1">
            <View class="flex-row items-center justify-between">
              <Text class="text-[11px] font-medium text-foreground">{translate("order.price")}</Text>
              <If when={activeInstrument()}>
                {(inst) => (
                  <Text class="text-[10px] text-muted-foreground">{translate("order.tickSize")}{" "}{inst().tickSize}</Text>
                )}
              </If>
            </View>
            <Input
              testID="order-price-input"
              value={limitPrice()}
              onChange={(e) => limitPrice.set(e.value)}
              placeholder={translate("order.limitPlaceholder")}
              keyboardType="decimal-pad"
              class="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
              style={{ fontVariant: ["tabular-nums"] }}
            />
            <View class="flex-row gap-1">
              <View
                role="button"
                onPress={() => fillLimitFromQuote("bid")}
                class="flex-1 py-0.5 rounded border border-border/80 bg-secondary/40 hover:bg-secondary items-center cursor-pointer"
              >
                <Text class="text-[10px] text-muted-foreground">{translate("order.bid")}{" "}{formatFixed(activeTicker()?.bid1, activeDigits())}</Text>
              </View>
              <View
                role="button"
                onPress={() => fillLimitFromQuote("ask")}
                class="flex-1 py-0.5 rounded border border-border/80 bg-secondary/40 hover:bg-secondary items-center cursor-pointer"
              >
                <Text class="text-[10px] text-muted-foreground">{translate("order.ask")}{" "}{formatFixed(activeTicker()?.ask1, activeDigits())}</Text>
              </View>
            </View>
          </View>
        </If>

        {/* Quantity Input */}
        <View class="gap-1">
          <View class="flex-row items-center justify-between">
            <Text class="text-[11px] font-medium text-foreground">{translate("order.lots")}</Text>
            <If when={activeInstrument()}>
              {(inst) => (
                <Text class="text-[10px] text-muted-foreground">
                  {inst().minVolume}–{inst().maxVolume}{" "}{translate("common.step")}{" "}{inst().stepVolume}
                </Text>
              )}
            </If>
          </View>
          <View class="flex-row items-center gap-1">
            <If when={activeInstrument()}>{inst => (
              <View
                testID="qty-dec-btn"
                role="button"
                tooltip={translate("order.stepDown")}
                accessibilityLabel={translate("order.decrease")}
                onPress={() => qty.set(stepDecimal(qty(), inst().stepVolume, -1, inst().minVolume, inst().maxVolume))}
                class="w-8 h-8 rounded-md border border-input bg-secondary/50 hover:bg-secondary items-center justify-center cursor-pointer"
              >
                <LucideIcon name="minus" size={13} tone="foreground" />
              </View>
            )}</If>
            <Input
              testID="order-qty-input"
              value={qty()}
              onChange={(e) => qty.set(e.value)}
              placeholder="0.10"
              keyboardType="decimal-pad"
              class="flex-1 h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
              style={{ fontVariant: ["tabular-nums"] }}
            />
            <If when={activeInstrument()}>{inst => (
              <View
                testID="qty-inc-btn"
                role="button"
                tooltip={translate("order.stepUp")}
                accessibilityLabel={translate("order.increase")}
                onPress={() => qty.set(stepDecimal(qty(), inst().stepVolume, 1, inst().minVolume, inst().maxVolume))}
                class="w-8 h-8 rounded-md border border-input bg-secondary/50 hover:bg-secondary items-center justify-center cursor-pointer"
              >
                <LucideIcon name="plus" size={13} tone="foreground" />
              </View>
            )}</If>
          </View>
          <View class="flex-row gap-1">
            {LOT_PRESETS.map((preset) => (
              <View
                testID={`lot-preset-${preset}`}
                role="button"
                onPress={() => qty.set(preset)}
                class="flex-1 py-0.5 rounded border border-border/80 bg-secondary/35 hover:bg-secondary items-center cursor-pointer"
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
        <View class="gap-1.5 pt-2 border-t border-border/60">
          <View class="flex-row items-center justify-between">
            <Text class="text-[11px] font-medium text-foreground">{translate("order.stops")}</Text>
            <If when={activeInstrument()}>
              {(inst) => (
                <Text class="text-[10px] text-muted-foreground">{translate("common.min")}{" "}{inst().stopLevel}{" "}{translate("unit.points")}</Text>
              )}
            </If>
          </View>
          <View class="flex-row gap-1.5">
            <View class="flex-1 gap-0.5">
              <Text class="text-[10px] text-muted-foreground">{translate("order.takeProfit")}</Text>
              <Input
                testID="order-tp-input"
                value={takeProfit()}
                onChange={(e) => takeProfit.set(e.value)}
                placeholder={translate("common.optional")}
                keyboardType="decimal-pad"
                class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                style={{ fontVariant: ["tabular-nums"] }}
              />
            </View>
            <View class="flex-1 gap-0.5">
              <Text class="text-[10px] text-muted-foreground">{translate("order.stopLoss")}</Text>
              <Input
                testID="order-sl-input"
                value={stopLoss()}
                onChange={(e) => stopLoss.set(e.value)}
                placeholder={translate("common.optional")}
                keyboardType="decimal-pad"
                class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                style={{ fontVariant: ["tabular-nums"] }}
              />
            </View>
          </View>
        </View>

        {/* Flat Margin Context */}
        <View class="pt-2 border-t border-border/60 gap-1">
          <View class="flex-row items-center justify-between">
            <Text class="text-[11px] text-muted-foreground">{translate("account.available")}</Text>
            <Text testID="ticket-margin-free" class="text-[11px] font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              {props.funds() ? `${formatMoney(props.funds()!.marginFree)} ${props.funds()!.currency}` : "--"}
            </Text>
          </View>
          <View class="flex-row items-center justify-between">
            <Text class="text-[11px] text-muted-foreground">{translate("order.contractSize")}</Text>
            <Text class="text-[11px] font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              {activeInstrument()?.contractSize ?? "--"}
            </Text>
          </View>
        </View>

        {/* Validation Hint */}
        <If when={orderValidation()}>
          {(msg) => (
            <View testID="order-validation-error" class="rounded bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5">
              <Text class="text-[11px] text-amber-500">{msg()}</Text>
            </View>
          )}
        </If>

        {/* Primary Submit Button */}
        <View
          testID="submit-order-btn"
          role="button"
          accessibilityLabel={side() === "buy" ? translate("order.submitBuy") : translate("order.submitSell")}
          accessibilityState={{ disabled: orderValidation() !== null || props.tradeBusy() }}
          onPress={() => {
            if (orderValidation() !== null || props.tradeBusy()) return;
            const draft = buildDraftOrder();
            if (draft) props.onRequestOrderConfirm(draft);
          }}
          class="h-9 rounded-md items-center justify-center cursor-pointer transition-colors"
          classList={{
            "bg-emerald-600 hover:bg-emerald-500": side() === "buy",
            "bg-rose-600 hover:bg-rose-500": side() === "sell",
            "opacity-45": orderValidation() !== null || props.tradeBusy(),
          }}
        >
          <Text class="text-xs font-semibold text-white">
            {side() === "buy"
              ? orderType() === "market" ? translate("order.marketBuy") : translate("order.limitBuy")
              : orderType() === "market" ? translate("order.marketSell") : translate("order.limitSell")}
          </Text>
        </View>
      </Scroll>
    </View>
  );

  const wideLayout = () => (
    <View class="flex-1 min-h-0">
      <If when={showList() && showCenter() && showOrder()}>
        <ResizablePanelGroup onResize={e => props.onResize(e.sizes[0], e.sizes[2])} handleAccessibilityLabel={translate("market.resize")} handleClass="bg-border group-hover:bg-primary" handleThumbClass="h-5 w-[3px] rounded-full bg-muted-foreground">
          <ResizablePanel size={props.widths().list} minSize={174} maxSize={420} fixed>{watchlistSection(false, false)}</ResizablePanel>
          <ResizablePanel minSize={390}>{centerSection()}</ResizablePanel>
          <ResizablePanel size={props.widths().ticket} minSize={218} maxSize={420} fixed>{ticketSection(false)}</ResizablePanel>
        </ResizablePanelGroup>
      </If>
      <If when={showList() && showCenter() && !showOrder()}>
        <ResizablePanelGroup onResize={e => props.onResize(e.sizes[0], props.widths().ticket)} handleAccessibilityLabel={translate("market.resize")} handleClass="bg-border group-hover:bg-primary" handleThumbClass="h-5 w-[3px] rounded-full bg-muted-foreground">
          <ResizablePanel size={props.widths().list} minSize={174} maxSize={420} fixed>{watchlistSection(false, false)}</ResizablePanel>
          <ResizablePanel minSize={390}>{centerSection()}</ResizablePanel>
        </ResizablePanelGroup>
      </If>
      <If when={!showList() && showCenter() && showOrder()}>
        <ResizablePanelGroup onResize={e => props.onResize(props.widths().list, e.sizes[1])} handleAccessibilityLabel={translate("market.resize")} handleClass="bg-border group-hover:bg-primary" handleThumbClass="h-5 w-[3px] rounded-full bg-muted-foreground">
          <ResizablePanel minSize={390}>{centerSection()}</ResizablePanel>
          <ResizablePanel size={props.widths().ticket} minSize={218} maxSize={420} fixed>{ticketSection(false)}</ResizablePanel>
        </ResizablePanelGroup>
      </If>
      <If when={showList() && !showCenter() && showOrder()}>
        <ResizablePanelGroup onResize={e => props.onResize(e.sizes[0], e.sizes[1])} handleAccessibilityLabel={translate("market.resize")} handleClass="bg-border group-hover:bg-primary" handleThumbClass="h-5 w-[3px] rounded-full bg-muted-foreground">
          <ResizablePanel size={props.widths().list} minSize={174}>{watchlistSection(false, false)}</ResizablePanel>
          <ResizablePanel size={props.widths().ticket} minSize={218}>{ticketSection(false)}</ResizablePanel>
        </ResizablePanelGroup>
      </If>
      <If when={showList() && !showCenter() && !showOrder()}>{watchlistSection(false, true)}</If>
      <If when={!showList() && showCenter() && !showOrder()}>{centerSection()}</If>
      <If when={!showList() && !showCenter() && showOrder()}>{ticketSection(true)}</If>
    </View>
  );

  return (
    <View class="flex-1 min-h-0">
      <If when={props.fullscreen() && showChart()} else={
        <If when={isWide()} else={
          <Scroll class="flex-1">
            <If when={showList()}>{watchlistSection(false, !showCenter() && !showOrder())}</If>
            <If when={showCenter()}>{centerSection()}</If>
            <If when={showOrder()}>{ticketSection(!showList() && !showCenter())}</If>
          </Scroll>
        }>
          {wideLayout()}
        </If>
      }>{chartSection()}</If>
      <Dialog testID="chart-picker-dialog" open={picker()} closeOnEscape closeOnBackdropPress onOpenChange={e => picker.set(e.open)}
        class="w-[440px] max-w-[92%] h-[380px] max-h-[85%] rounded-xl border border-border bg-card p-3 gap-2" backdropClass="bg-black/50" style={{ margin: "auto" }}>
        <View class="flex-row items-center justify-between"><Text class="text-sm font-bold text-foreground">{translate("market.select")}</Text>
          <View role="button" accessibilityLabel={translate("market.closeList")} onPress={() => picker.set(false)}><Text class="text-sm text-muted-foreground">{translate("common.close")}</Text></View>
        </View>
        <Input testID="picker-search" placeholder={translate("market.search")} value={search()} onChange={e => search.set(e.value)} class="h-8 rounded border border-input px-2 text-xs text-foreground" />
        {watchlistSection(true)}
      </Dialog>
    </View>
  );
}
