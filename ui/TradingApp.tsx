import { t as translate } from "nsh/i18n";
import { batch, effect, Keyboard, keymap, lifecycle, network, Overlay, signal, Storage, Text, View, wakeCount } from "nsh";
import { Button, Toast, ToastManager, ToastStack } from "nsh/base";
import type { ToastEntry } from "nsh/base";
import type { WindowPlacement } from "nsh/desktop";
import { currentWindow, titleBar } from "nsh/desktop";
import type { CfdSession, TradeResult } from "../cfd";
import type {
  Funds,
  HistoricalOrder,
  Instrument,
  Interval,
  MarketListing,
  Order,
  PlaceOrder,
  Position,
  Ticker,
} from "../cfd/model";
import { AccountView } from "./AccountView";
import {
  CancelConfirmDialog,
  ClosePositionDialog,
  OrderConfirmDialog,
  ProtectionConfirmDialog,
} from "./ConfirmModals";
import type { ProtectionConfirmDraft } from "./ConfirmModals";
import { categorizeSymbol, formatMoney, formatTradeSummary, pickDefaultSymbol } from "./format";
import type { SymbolCategory } from "./format";
import { AppLogo, LucideIcon } from "./Icons";
import { candleHistory } from "./chartHistory";
import { MarketView } from "./MarketView";
import { OrdersView } from "./OrdersView";
import { createAppSettings } from "./settings";
import type { AppSettings, SettingsTab } from "./settings";

export type AppTab = "market" | "orders" | "account";

interface ToastPayload {
  tone: "ok" | "warn" | "error";
  text: string;
}

export interface TradingAppProps {
  initialSession: CfdSession;
  initialInstruments?: Instrument[];
  quoteWatchlist?: boolean;
  settings?: AppSettings;
  onSettings?: (tab?: SettingsTab) => void;
  warning?: string;
  pollIntervalMs?: number;
  historyPageSize?: number;
}

export function TradingApp(props: TradingAppProps) {
  const pageSize = props.historyPageSize ?? 10;
  const appSettings = props.settings ?? createAppSettings();

  const session = () => props.initialSession;
  function openSettings(tab?: SettingsTab) { if (!tradeBusy()) props.onSettings?.(tab); }
  const activeTab = signal<AppTab>("market");

  // Core data signals
  const instruments = signal<MarketListing[]>([]);
  const selectedSymbol = signal<string>("");
  const selectedCategory = signal<SymbolCategory>("metals");
  const tickers = signal<Record<string, Ticker>>({});
  const chart = candleHistory((symbol, iv, end) => session().candles(symbol, iv, "buy", end));
  const fullscreen = signal(false);
  const chartWindow = currentWindow();
  let previousPlacement: WindowPlacement | undefined;
  function setFullscreen(value: boolean) {
    if (value === fullscreen()) return;
    fullscreen.set(value);
    if (value) {
      previousPlacement = chartWindow.state()?.placement;
      if (previousPlacement && previousPlacement.mode !== "fullScreen") chartWindow.setMode("fullScreen");
    } else if (previousPlacement) {
      const placement = previousPlacement;
      previousPlacement = undefined;
      if (placement.mode !== "fullScreen") chartWindow.setPlacement(placement);
    }
  }
  chartWindow.on("modeChange", e => {
    if (fullscreen() && e.mode !== "fullScreen") { previousPlacement = undefined; fullscreen.set(false); }
  });
  effect(() => {
    if ((activeTab() !== "market" || !appSettings.panels().chart) && fullscreen()) {
      setFullscreen(false);
    }
  });
  const interval = signal<Interval>("15m");
  const funds = signal<Funds | null>(null);
  const positions = signal<Position[]>([]);
  const openOrders = signal<Order[]>([]);
  const historyOrders = signal<HistoricalOrder[]>([]);
  const historyDays = signal<7 | 30 | 60 | 90>(30);
  let historyAnchor = Date.now();
  const historyCursors = signal<(string | undefined)[]>([undefined]);
  const historyHasNext = signal(false);
  const favorites = signal<string[]>([]);
  function toggleFavorite(symbol: string) {
    const list = favorites();
    const next = list.includes(symbol) ? list.filter(s => s !== symbol) : [...list, symbol];
    favorites.set(next);
    void Storage.setItem("favoriteSymbols", JSON.stringify(next)).catch(() => showNotice("warn", translate("market.favoriteSaveFailed")));
  }
  const marketWidths = signal({ list: 218, ticket: 272 });
  const activityHeight = signal(166);
  const watchlist = signal<MarketListing[]>([]);

  // Loading & error states
  const bootError = signal<string | null>(null);
  const quoteError = signal<string | null>(null);

  const ordersLoading = signal(false);
  const openOrdersError = signal<string | null>(null);
  const historyError = signal<string | null>(null);
  const accountLoading = signal(false);
  const fundsError = signal<string | null>(null);
  const positionsError = signal<string | null>(null);
  const tradeBusy = signal(false);

  // Modals & floating toasts
  const confirmOrder = signal<PlaceOrder | null>(null);
  const confirmProtection = signal<ProtectionConfirmDraft | null>(null);
  const confirmCancel = signal<Order | null>(null);
  const confirmClose = signal<Position | null>(null);

  const toastManager = new ToastManager({ duration: 220, exitDuration: 180 });
  const toasts = signal<ToastEntry[]>([]);
  const toastExpanded = signal(false);
  let toastSeq = 0;

  function syncToasts() {
    toasts.set(toastManager.visible(3));
  }

  function showNotice(tone: "ok" | "warn" | "error", text: string) {
    const id = `toast-${++toastSeq}`;
    const timeout = tone === "ok" ? 4500 : tone === "warn" ? 6500 : 8000;
    toastManager.push(id, { tone, text } satisfies ToastPayload, { timeout });
    syncToasts();
  }

  function dismissToast(id: string) {
    if (toastManager.dismiss(id)) {
      syncToasts();
    }
  }

  if (props.warning) {
    showNotice("warn", props.warning);
  }

  // Advance toast timers only while at least one toast is mounted.
  effect(() => {
    if (toasts().length === 0) return;
    const timer = setInterval(() => {
      const res = toastManager.advance(toastExpanded());
      if (res.changed) syncToasts();
    }, 150);
    return () => clearInterval(timer);
  });

  // Monotonic guards against out-of-order async responses across symbol/session switches.
  let sessionEpoch = 0;
  let ordersSeq = 0;
  let quoteSeq = 0;
  let accountSeq = 0;

  const isOffline = () => !network().online;
  const currentTicker = () => tickers()[selectedSymbol()];
  const historyPage = () => historyCursors().length;

  async function refreshQuotes(epoch = sessionEpoch) {
    const seq = ++quoteSeq;
    try {
      const list = await session().tickers();
      if (epoch !== sessionEpoch || seq !== quoteSeq) return;
      const map: Record<string, Ticker> = {};
      for (const t of list) map[t.symbol] = t;
      tickers.set(map);
      quoteError.set(null);
    } catch (e) {
      if (epoch !== sessionEpoch || seq !== quoteSeq) return;
      quoteError.set(e instanceof Error ? e.message : translate("quote.failed"));
    }
  }

  function refreshCandles(sym = selectedSymbol(), iv = interval(), epoch = sessionEpoch) {
    if (epoch !== sessionEpoch) return;
    chart.select(sym, iv);
    return chart.fetchPage();
  }

  async function refreshAccount(epoch = sessionEpoch) {
    const seq = ++accountSeq;
    accountLoading.set(true);
    const s = session();
    const [fundsRes, posRes] = await Promise.allSettled([s.funds(), s.positions()]);
    if (epoch !== sessionEpoch || seq !== accountSeq) return;
    batch(() => {
      if (fundsRes.status === "fulfilled") {
        funds.set(fundsRes.value);
        fundsError.set(null);
      } else {
        funds.set(null);
        fundsError.set(fundsRes.reason instanceof Error ? fundsRes.reason.message : translate("account.fundsFailed"));
      }
      if (posRes.status === "fulfilled") {
        positions.set(posRes.value);
        positionsError.set(null);
      } else {
        positionsError.set(posRes.reason instanceof Error ? posRes.reason.message : translate("account.positionsFailed"));
      }
      accountLoading.set(false);
    });
  }

  async function refreshOrders(sym = selectedSymbol(), epoch = sessionEpoch) {
    if (!sym) return;
    const seq = ++ordersSeq;
    ordersLoading.set(true);
    const s = session();
    const cursors = historyCursors();
    const pageNo = cursors.length;
    const cursor = cursors[pageNo - 1];
    if (pageNo === 1) historyAnchor = Date.now();
    const days = historyDays();
    const day = 86_400_000;
    const endTime = historyAnchor - Math.max(0, days - 30) * day;
    const startTime = Math.max(historyAnchor - days * day, Date.now() - 90 * day + 1000);
    const [openRes, histRes] = await Promise.allSettled([
      s.orders(sym),
      s.history(sym, { pageNo, cursor, startTime, endTime, limit: pageSize }),
    ]);
    if (epoch !== sessionEpoch || seq !== ordersSeq || selectedSymbol() !== sym) return;
    batch(() => {
      if (openRes.status === "fulfilled") {
        openOrders.set(openRes.value);
        openOrdersError.set(null);
      } else {
        openOrdersError.set(openRes.reason instanceof Error ? openRes.reason.message : translate("orders.readFailed"));
      }
      if (histRes.status === "fulfilled") {
        historyOrders.set(histRes.value);
        historyHasNext.set(histRes.value.length >= pageSize);
        historyError.set(null);
      } else {
        historyOrders.set([]);
        historyHasNext.set(false);
        historyError.set(histRes.reason instanceof Error ? histRes.reason.message : translate("orders.historyFailed"));
      }
      ordersLoading.set(false);
    });
  }

  function quoteListing(ticker: Ticker): MarketListing {
    const precision = (price: string) => price.split(".")[1]?.length ?? 0;
    const digits = Math.max(precision(ticker.ask1), precision(ticker.bid1));
    return { symbol: ticker.symbol, digits: String(digits) };
  }

  async function bootstrapSession(initialInstruments?: Instrument[]) {
    const epoch = ++sessionEpoch;
    const quotes = props.quoteWatchlist ? await session().tickers() : undefined;
    const instList: MarketListing[] = quotes
      ? quotes.map(quoteListing)
      : (initialInstruments ?? await session().instruments()).map(rule => ({ symbol: rule.symbol, digits: rule.digits, rule }));
    if (epoch !== sessionEpoch) return;
    const visible = instList.filter(item => !item.symbol.includes("."));
    let saved: string[] = [];
    try {
      const list = JSON.parse(await Storage.getItem("favoriteSymbols") ?? "[]");
      if (Array.isArray(list)) saved = list.filter(s => typeof s === "string");
    } catch { /* Start with the market categories when preferences are unavailable. */ }
    if (epoch !== sessionEpoch) return;
    const firstFavorite = saved.find(symbol => visible.some(i => i.symbol === symbol));
    const initialPick = pickDefaultSymbol(visible);
    const firstSym = firstFavorite ?? initialPick.symbol;
    batch(() => {
      instruments.set(instList);
      watchlist.set(visible);
      favorites.set(saved);
      selectedCategory.set(firstFavorite ? "favorites" : initialPick.category);
      selectedSymbol.set(firstSym);
      tickers.set(Object.fromEntries((quotes ?? []).map(ticker => [ticker.symbol, ticker])));
      openOrders.set([]);
      historyOrders.set([]);
      historyCursors.set([undefined]);
      historyHasNext.set(false);
      bootError.set(null);
      quoteError.set(null);
      openOrdersError.set(null);
      historyError.set(null);
      fundsError.set(null);
      positionsError.set(null);
    });
    await Promise.all([
      ...(quotes ? [] : [refreshQuotes(epoch)]),
      refreshAccount(epoch),
      firstSym ? refreshCandles(firstSym, interval(), epoch) : Promise.resolve(),
      firstSym ? refreshOrders(firstSym, epoch) : Promise.resolve(),
    ]);
  }

  async function refreshActiveTab() {
    const epoch = sessionEpoch;
    const tab = activeTab();
    if (tab === "market") {
      await Promise.all([
        refreshQuotes(epoch),
        refreshCandles(selectedSymbol(), interval(), epoch),
        refreshAccount(epoch),
        refreshOrders(selectedSymbol(), epoch),
      ]);
    } else if (tab === "orders") {
      await refreshOrders(selectedSymbol(), epoch);
    } else {
      await refreshAccount(epoch);
    }
  }

  function handleSelectSymbol(sym: string, syncCategory = false) {
    if (!sym || tradeBusy()) return;
    if (syncCategory) {
      const item = instruments().find((i) => i.symbol === sym);
      const category = categorizeSymbol(sym, item?.rule?.symbolCategory);
      if (category) selectedCategory.set(category);
    }
    if (sym === selectedSymbol()) return;
    batch(() => {
      selectedSymbol.set(sym);
      confirmOrder.set(null);
      confirmProtection.set(null);
      openOrders.set([]);
      historyOrders.set([]);
      historyCursors.set([undefined]);
      historyHasNext.set(false);
    });
    void refreshCandles(sym, interval());
    void refreshOrders(sym);
  }

  function cycleSymbol(delta: 1 | -1) {
    const list = watchlist();
    if (list.length < 2) return;
    const idx = list.findIndex((i) => i.symbol === selectedSymbol());
    const next = (idx + delta + list.length) % list.length;
    handleSelectSymbol(list[next].symbol, true);
  }

  function handleIntervalChange(next: Interval) {
    if (next === interval()) return;
    confirmOrder.set(null);
    confirmProtection.set(null);
    interval.set(next);
    void refreshCandles(selectedSymbol(), next);
  }

  function handleHistoryDaysChange(days: 7 | 30 | 60 | 90) {
    historyDays.set(days);
    historyCursors.set([undefined]);
    void refreshOrders(selectedSymbol());
  }

  function handleNextHistoryPage() {
    const rows = historyOrders();
    if (!rows.length || !historyHasNext()) return;
    const lastId = rows[rows.length - 1].orderId;
    historyCursors.update((prev) => [...prev, lastId]);
    void refreshOrders(selectedSymbol());
  }

  function handlePrevHistoryPage() {
    if (historyCursors().length <= 1) return;
    historyCursors.update((prev) => prev.slice(0, -1));
    void refreshOrders(selectedSymbol());
  }

  async function afterTradeResult(result: TradeResult) {
    showNotice(result.status === "unconfirmed" ? "warn" : "ok", formatTradeSummary(result));
    await Promise.all([
      refreshAccount(),
      refreshOrders(selectedSymbol()),
      refreshQuotes(),
    ]);
  }

  async function executePlaceOrder(directOrder?: PlaceOrder) {
    const order = directOrder ?? confirmOrder();
    if (!order || tradeBusy()) return;
    tradeBusy.set(true);
    try {
      const result = await session().place(order);
      confirmOrder.set(null);
      await afterTradeResult(result);
    } catch (e) {
      confirmOrder.set(null);
      showNotice("error", e instanceof Error ? e.message : translate("order.failed"));
    } finally {
      tradeBusy.set(false);
    }
  }

  function requestOrder(order: PlaceOrder) {
    Keyboard.dismiss();
    if (appSettings.confirmOrder()) {
      confirmOrder.set(order);
    } else {
      void executePlaceOrder(order);
    }
  }

  function requestCancel(order: Order) {
    if (appSettings.confirmCancel()) {
      confirmCancel.set(order);
    } else {
      void executeCancelOrder(order);
    }
  }

  function requestClose(position: Position) {
    if (appSettings.confirmClose()) {
      confirmClose.set(position);
    } else {
      void executeClosePosition(position, position.qty);
    }
  }

  function requestProtection(draft: ProtectionConfirmDraft) {
    Keyboard.dismiss();
    if (appSettings.confirmProtection()) {
      confirmProtection.set(draft);
    } else {
      void executeModifyProtection(draft);
    }
  }

  async function executeCancelOrder(order: Order) {
    if (tradeBusy()) return;
    tradeBusy.set(true);
    try {
      const result = await session().cancel(order.symbol, order.orderId);
      confirmCancel.set(null);
      if (result.status === "filled") {
        showNotice("warn", translate("cancel.alreadyFilled", { orderId: order.orderId, summary: formatTradeSummary(result) }));
      } else {
        showNotice(result.status === "unconfirmed" ? "warn" : "ok", formatTradeSummary(result));
      }
      await Promise.all([refreshAccount(), refreshOrders(selectedSymbol())]);
    } catch (e) {
      confirmCancel.set(null);
      showNotice("error", e instanceof Error ? e.message : translate("cancel.failed"));
    } finally {
      tradeBusy.set(false);
    }
  }

  async function executeModifyProtection(draft: ProtectionConfirmDraft) {
    if (tradeBusy()) return;
    tradeBusy.set(true);
    try {
      const protection = draft.kind === "tp" ? { takeProfit: draft.price } : { stopLoss: draft.price };
      const result = await session().modifyProtection(draft.position.positionId, protection);
      confirmProtection.set(null);
      await afterTradeResult(result);
    } catch (e) {
      confirmProtection.set(null);
      showNotice("error", e instanceof Error ? e.message : translate("protection.failed"));
    } finally {
      tradeBusy.set(false);
    }
  }

  async function executeClosePosition(position: Position, qty: string) {
    if (tradeBusy()) return;
    tradeBusy.set(true);
    try {
      const result = await session().close(position.positionId, qty);
      confirmClose.set(null);
      await afterTradeResult(result);
    } catch (e) {
      confirmClose.set(null);
      showNotice("error", e instanceof Error ? e.message : translate("close.failed"));
    } finally {
      tradeBusy.set(false);
    }
  }

  function loadSession(initialInstruments?: Instrument[]) {
    void bootstrapSession(initialInstruments).catch((e) => {
      bootError.set(e instanceof Error ? e.message : translate("connection.sessionFailed"));
    });
  }
  loadSession(props.initialInstruments);

  // Foreground-only polling for the visible tab (paused in background or offline).
  effect(() => {
    const state = lifecycle();
    const online = network().online;
    const tab = activeTab();
    const refreshMs = appSettings.quoteRefreshMs();
    const _wakes = wakeCount();
    if (state !== "active" || !online) return;
    const pollMs = props.pollIntervalMs ?? (tab === "market" ? refreshMs : 5000);
    if (pollMs <= 0) return;

    const timer = setInterval(() => {
      if (lifecycle() !== "active" || !network().online) return;
      if (tab === "market") {
        void refreshQuotes().then(() => refreshAccount());
        void refreshCandles();
      } else if (tab === "orders") {
        void refreshOrders(selectedSymbol());
      } else {
        void refreshAccount();
      }
    }, pollMs);

    return () => clearInterval(timer);
  });

  // Refresh on return to foreground or system wake.
  let seenLifecycle = false;
  effect(() => {
    const state = lifecycle();
    const _wakes = wakeCount();
    const online = network().online;
    if (!seenLifecycle) {
      seenLifecycle = true;
      return;
    }
    if (state === "active" && online) {
      // Cancel a pending wake refresh if connectivity changes during the transition.
      // Read tab and request signals outside this lifecycle subscription.
      const timer = setTimeout(() => { void refreshActiveTab(); }, 0);
      return () => clearTimeout(timer);
    }
  });

  // Keyboard shortcuts for macOS desktop navigation.
  effect(() => {
    try {
      const unbind = keymap.bind({
        "mod+1": () => activeTab.set("market"),
        "mod+2": () => {
          activeTab.set("orders");
          void refreshOrders(selectedSymbol());
        },
        "mod+3": () => {
          activeTab.set("account");
          void refreshAccount();
        },
        "mod+r": () => { void refreshActiveTab(); },
        "mod+,": () => openSettings(),
        "mod+k": () => openSettings(),
        "mod+[": () => cycleSymbol(-1),
        "mod+]": () => cycleSymbol(1),
      });
      return unbind;
    } catch {
      return undefined;
    }
  });

  const referenceOrderPrice = () => {
    const o = confirmOrder();
    const t = currentTicker();
    if (!o || !t) return "--";
    return o.side === "buy" ? t.ask1 : t.bid1;
  };

  return (
    <View
      testID="app-root"
      class="flex-1 bg-background pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
    >
      {/* Unified macOS Title Bar & Navigation Strip (traffic lights sit inline at left) */}
      <View
        class="flex-row items-center gap-2 border-b border-border bg-card/70"
        classList={{ hidden: fullscreen() && activeTab() === "market" }}
        style={{
          height: Math.max(38, titleBar().height),
          paddingLeft: titleBar().left > 0 ? titleBar().left + 6 : 10,
          paddingRight: titleBar().right > 0 ? titleBar().right + 6 : 10,
        }}
      >
        {/* Left: Brand Logo + Bitget Status Pill + Primary Nav Tabs */}
        <View desktop={{ windowDrag: false }} class="flex-row items-center gap-2.5">
          <AppLogo size={20} testID="topbar-app-logo" />
          <Button
            testID="mode-pill"
            tooltip={translate("connection.manage")}
            accessibilityLabel={translate("settings.tabBitget")}
            onPress={() => openSettings("bitget")}
            class="flex-row items-center gap-1.5 px-2 py-0.5 rounded-full border cursor-pointer bg-emerald-500/10 border-emerald-500/30 hover:bg-emerald-500/15"
          >
            <View class="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <Text class="text-[11px] font-semibold text-emerald-500">{translate("connection.connected")}</Text>
          </Button>

          <View role="tablist" class="flex-row items-center gap-0.5 rounded-md bg-secondary/70 p-0.5">
            {([
              ["market", "nav.market", "nav.marketShortcut"],
              ["orders", "nav.orders", "nav.ordersShortcut"],
              ["account", "nav.account", "nav.accountShortcut"],
            ] as const).map(([id, label, tip]) => {
              const selected = () => activeTab() === id;
              return (
                <Button
                  testID={`nav-tab-${id}`}
                  role="tab"
                  tooltip={translate(tip)}
                  accessibilityLabel={translate(label)}
                  selected={selected()}
                  onPress={() => {
                    activeTab.set(id);
                    if (id === "orders") void refreshOrders(selectedSymbol());
                    if (id === "account") void refreshAccount();
                  }}
                  class="px-2.5 py-1 rounded-[5px] cursor-pointer transition-colors"
                  classList={{
                    "bg-background": selected(),
                    "hover:bg-background/40": !selected(),
                  }}
                >
                  <Text
                    class="text-[11px] font-semibold"
                    classList={{
                      "text-foreground": selected(),
                      "text-muted-foreground": !selected(),
                    }}
                  >
                    {translate(label)}
                  </Text>
                </Button>
              );
            })}
          </View>
        </View>

        {/* Draggable Window Title Spacer */}
        <View desktop={{ windowDrag: true }} class="flex-1 self-stretch" />

        {/* Right: Compact Equity Readout + Offline Status + Icon Action Buttons */}
        <View desktop={{ windowDrag: false }} class="flex-row items-center gap-1.5">
          <If when={funds()}>
            {(f) => (
              <View class="flex-row items-center gap-1.5 mr-1.5">
                <Text class="text-[10px] text-muted-foreground">{translate("account.equityShort")}</Text>
                <Text testID="topbar-equity" class="text-[11px] font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {formatMoney(f().equity)} {f().currency}
                </Text>
                <View class="w-px h-3 bg-border mx-0.5" />
                <Text class="text-[10px] text-muted-foreground">{translate("account.availableShort")}</Text>
                <Text testID="topbar-margin-free" class="text-[11px] font-semibold text-emerald-500" style={{ fontVariant: ["tabular-nums"] }}>
                  {formatMoney(f().marginFree)}
                </Text>
              </View>
            )}
          </If>

          <If when={isOffline()}>
            <View testID="offline-indicator" class="flex-row items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 mr-1">
              <LucideIcon name="wifi-off" size={12} tone="rose" />
              <Text class="text-[11px] font-semibold text-rose-500">{translate("connection.offline")}</Text>
            </View>
          </If>

          <Button
            testID="topbar-settings-btn"
            tooltip={translate("settings.openShortcut")}
            accessibilityLabel={translate("settings.title")}
            onPress={() => openSettings()}
            class="w-7 h-7 rounded-md items-center justify-center hover:bg-secondary cursor-pointer transition-colors"
          >
            <LucideIcon name="settings" size={15} tone="muted" />
          </Button>
        </View>
      </View>

      {/* Boot Error Fallback or Main Workspace */}
      <If
        when={bootError()}
        else={
          <View class="flex-1 min-h-0">
            <If when={activeTab() === "market"}>
              <MarketView
                session={session()}
                panels={appSettings.panels}
                widths={marketWidths}
                activityHeight={activityHeight}
                onActivityResize={height => activityHeight.set(height)}
                onResize={(list, ticket) => marketWidths.set({ list, ticket })}
                favorites={favorites}
                onToggleFavorite={toggleFavorite}
                positionsError={positionsError}
                openError={openOrdersError}
                onRefreshActivity={() => { void refreshOrders(); void refreshAccount(); }}
                watchlist={watchlist}
                instruments={instruments}
                selectedCategory={selectedCategory}
                selectedSymbol={selectedSymbol}
                tickers={tickers}
                candles={chart.rows}
                fullscreen={fullscreen}
                onFullscreen={setFullscreen}
                onNotice={(message) => showNotice("warn", message)}
                paging={chart.paging}
                pageError={chart.pageError}
                exhausted={chart.exhausted}
                onOlder={() => { void chart.fetchPage(true); }}
                interval={interval}
                candlesLoading={chart.loading}
                candlesError={chart.error}
                quoteError={quoteError}
                offline={isOffline}
                funds={funds}
                positions={positions}
                openOrders={openOrders}
                tradeBusy={tradeBusy}
                onSelectCategory={(cat) => selectedCategory.set(cat)}
                onSelectSymbol={(sym) => handleSelectSymbol(sym, false)}
                onIntervalChange={handleIntervalChange}
                onRetryCandles={() => { void refreshCandles(); }}
                onRefreshQuotes={() => { void refreshQuotes(); }}
                onRequestOrderConfirm={requestOrder}
                onRequestProtectionConfirm={requestProtection}
                onRequestCancelOrder={requestCancel}
                onRequestClosePosition={requestClose}
                onNavigateTab={(tab) => {
                  activeTab.set(tab);
                  if (tab === "orders") void refreshOrders(selectedSymbol());
                  if (tab === "account") void refreshAccount();
                }}
              />
            </If>

            <If when={activeTab() === "orders"}>
              <OrdersView
                instruments={instruments}
                selectedSymbol={selectedSymbol}
                openOrders={openOrders}
                historyOrders={historyOrders}
                historyPage={historyPage}
                historyHasNext={historyHasNext}
                historyDays={historyDays}
                loading={ordersLoading}
                openError={openOrdersError}
                historyError={historyError}
                tradeBusy={tradeBusy}
                onSelectSymbol={(sym) => handleSelectSymbol(sym, true)}
                onHistoryDaysChange={handleHistoryDaysChange}
                onPrevHistoryPage={handlePrevHistoryPage}
                onNextHistoryPage={handleNextHistoryPage}
                onRefresh={() => { void refreshOrders(selectedSymbol()); }}
                onRequestCancel={requestCancel}
              />
            </If>

            <If when={activeTab() === "account"}>
              <AccountView
                funds={funds}
                positions={positions}
                fundsError={fundsError}
                positionsError={positionsError}
                loading={accountLoading}
                tradeBusy={tradeBusy}
                onRefresh={() => { void refreshAccount(); }}
                onOpenConnect={() => openSettings("bitget")}
                onRequestClose={requestClose}
                onJumpToMarket={(sym) => {
                  handleSelectSymbol(sym, true);
                  activeTab.set("market");
                }}
              />
            </If>
          </View>
        }
      >
        {(err) => (
          <View testID="boot-error-view" class="flex-1 items-center justify-center p-6 gap-2.5">
            <Text class="text-sm font-semibold text-rose-500">{props.quoteWatchlist ? translate("quote.listFailed") : translate("account.symbolsFailed")}</Text>
            <Text class="text-xs text-muted-foreground">{err()}</Text>
            <View class="flex-row gap-2 pt-1">
              <View
                role="button"
                onPress={() => loadSession()}
                class="px-3.5 py-1.5 rounded-md bg-primary cursor-pointer"
              >
                <Text class="text-xs font-semibold text-primary-foreground">{translate("connection.retry")}</Text>
              </View>
              <View
                role="button"
                onPress={() => openSettings("bitget")}
                class="px-3.5 py-1.5 rounded-md bg-secondary cursor-pointer"
              >
                <Text class="text-xs font-medium text-foreground">{translate("connection.check")}</Text>
              </View>
            </View>
          </View>
        )}
      </If>

      {/* Floating Action Toasts */}
      <If when={toasts().length > 0}>
        <Overlay class="right-3 bottom-3 w-[340px]">
          <ToastStack
            placement="bottomRight"
            class="w-full"
            onExpandedChange={(e) => toastExpanded.set(e.expanded)}
            onCancel={() => {
              const list = toasts();
              const newest = list[list.length - 1];
              if (newest) dismissToast(newest.id);
            }}
          >
            <Each of={toasts()} key={(item) => item.id}>
              {(entry) => {
                const payload = () => entry().value as ToastPayload;
                const isNewest = () => {
                  const list = toasts();
                  return list.length > 0 && list[list.length - 1].id === entry().id;
                };
                return (
                  <Toast
                    testID={isNewest() ? "status-notice" : `status-notice-${entry().id}`}
                    transitionStatus={entry().status}
                    accessibilityLabel={payload().text}
                    onDismissRequest={() => dismissToast(entry().id)}
                    startingClass="opacity-0 translate-y-2"
                    endingClass="opacity-0 translate-x-4"
                    class="w-full flex-row items-center gap-2 px-3 py-2 rounded-lg border bg-card transition-all"
                    classList={{
                      "border-emerald-500/40": payload().tone === "ok",
                      "border-amber-500/40": payload().tone === "warn",
                      "border-rose-500/40": payload().tone === "error",
                    }}
                    style={{ boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)" }}
                  >
                    <LucideIcon
                      name={payload().tone === "ok" ? "check-circle" : payload().tone === "warn" ? "alert-triangle" : "alert-circle"}
                      size={14}
                      tone={payload().tone === "ok" ? "emerald" : payload().tone === "warn" ? "amber" : "rose"}
                    />
                    <Text class="text-xs font-medium text-foreground flex-1">
                      {payload().text}
                    </Text>
                    <View
                      testID={isNewest() ? "dismiss-notice-btn" : undefined}
                      role="button"
                      tooltip={translate("notice.dismiss")}
                      accessibilityLabel={translate("notice.dismiss")}
                      onPress={() => dismissToast(entry().id)}
                      class="w-5 h-5 rounded items-center justify-center hover:bg-secondary cursor-pointer"
                    >
                      <LucideIcon name="x" size={12} tone="muted" />
                    </View>
                  </Toast>
                );
              }}
            </Each>
          </ToastStack>
        </Overlay>
      </If>

      {/* Modals */}
      <OrderConfirmDialog
        order={confirmOrder}
        referencePrice={referenceOrderPrice}
        busy={tradeBusy}
        onCancel={() => confirmOrder.set(null)}
        onConfirm={() => { void executePlaceOrder(); }}
      />

      <CancelConfirmDialog
        order={confirmCancel}
        busy={tradeBusy}
        onCancel={() => confirmCancel.set(null)}
        onConfirm={(o) => { void executeCancelOrder(o); }}
      />

      <ClosePositionDialog
        position={confirmClose}
        instrument={() => instruments().find((i) => i.symbol === confirmClose()?.symbol)?.rule}
        busy={tradeBusy}
        onCancel={() => confirmClose.set(null)}
        onConfirm={(p, q) => { void executeClosePosition(p, q); }}
      />

      <ProtectionConfirmDialog
        draft={confirmProtection}
        instrument={() => instruments().find((i) => i.symbol === confirmProtection()?.position.symbol)?.rule}
        busy={tradeBusy}
        onCancel={() => confirmProtection.set(null)}
        onConfirm={(d) => { void executeModifyProtection(d); }}
      />
    </View>
  );
}
