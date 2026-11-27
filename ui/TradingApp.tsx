import { batch, colorScheme, effect, keymap, lifecycle, network, setColorScheme, signal, Text, View, wakeCount } from "nsh";
import { createDemoSession, createLiveSession } from "../cfd";
import type { CfdSession, PendingTrade, TradeResult } from "../cfd";
import type {
  Candle,
  Credentials,
  Funds,
  HistoricalOrder,
  Instrument,
  Interval,
  Order,
  PlaceOrder,
  Position,
  Side,
  Ticker,
} from "../cfd/model";
import { AccountDialog } from "./AccountDialog";
import { AccountView } from "./AccountView";
import {
  AcknowledgeReviewDialog,
  CancelConfirmDialog,
  ClosePositionDialog,
  OrderConfirmDialog,
} from "./ConfirmModals";
import { formatMoney, formatTradeSummary, pendingKindLabel } from "./format";
import { MarketView } from "./MarketView";
import { OrdersView } from "./OrdersView";

export type AppTab = "market" | "orders" | "account";

export interface TradingAppProps {
  initialSession?: CfdSession;
  initialMode?: "demo" | "live";
  pollIntervalMs?: number;
  historyPageSize?: number;
}

export function TradingApp(props: TradingAppProps = {}) {
  const pollMs = props.pollIntervalMs ?? 5000;
  const pageSize = props.historyPageSize ?? 10;

  const session = signal<CfdSession>(props.initialSession ?? createDemoSession());
  const mode = signal<"demo" | "live">(props.initialMode ?? "demo");
  const activeTab = signal<AppTab>("market");

  // Core data signals
  const instruments = signal<Instrument[]>([]);
  const selectedSymbol = signal<string>("");
  const tickers = signal<Record<string, Ticker>>({});
  const candles = signal<Candle[]>([]);
  const interval = signal<Interval>("15m");
  const candleSide = signal<Side>("buy");
  const funds = signal<Funds | null>(null);
  const positions = signal<Position[]>([]);
  const openOrders = signal<Order[]>([]);
  const historyOrders = signal<HistoricalOrder[]>([]);
  const historyDays = signal<7 | 30>(30);
  const historyCursors = signal<(string | undefined)[]>([undefined]);
  const historyHasNext = signal(false);
  const pendingTrade = signal<PendingTrade | null>(null);

  // Loading & error states
  const bootError = signal<string | null>(null);
  const quoteError = signal<string | null>(null);
  const candlesLoading = signal(false);
  const candlesError = signal<string | null>(null);
  const ordersLoading = signal(false);
  const openOrdersError = signal<string | null>(null);
  const historyError = signal<string | null>(null);
  const accountLoading = signal(false);
  const fundsError = signal<string | null>(null);
  const positionsError = signal<string | null>(null);
  const tradeBusy = signal(false);

  // Modals & notifications
  const accountDialogOpen = signal(false);
  const confirmOrder = signal<PlaceOrder | null>(null);
  const confirmCancel = signal<Order | null>(null);
  const confirmClose = signal<Position | null>(null);
  const ackDialogOpen = signal(false);
  const notice = signal<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);

  // Monotonic guards against out-of-order async responses across symbol/session switches.
  let sessionEpoch = 0;
  let candleSeq = 0;
  let ordersSeq = 0;
  let quoteSeq = 0;
  let accountSeq = 0;

  const isOffline = () => !network().online;
  const currentInstrument = () => instruments().find((i) => i.symbol === selectedSymbol());
  const currentTicker = () => tickers()[selectedSymbol()];
  const historyPage = () => historyCursors().length;

  function showNotice(tone: "ok" | "warn" | "error", text: string) {
    notice.set({ tone, text });
  }

  async function refreshPending(epoch = sessionEpoch) {
    try {
      const p = await session().pending();
      if (epoch === sessionEpoch) pendingTrade.set(p);
    } catch {
      // Keep last known pending state if journal read transiently fails.
    }
  }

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
      quoteError.set(e instanceof Error ? e.message : "行情获取失败");
    }
  }

  async function refreshCandles(sym = selectedSymbol(), iv = interval(), side = candleSide(), epoch = sessionEpoch) {
    if (!sym) return;
    const seq = ++candleSeq;
    candlesLoading.set(true);
    candlesError.set(null);
    try {
      const rows = await session().candles(sym, iv, side);
      if (epoch !== sessionEpoch || seq !== candleSeq || selectedSymbol() !== sym) return;
      candles.set(rows);
    } catch (e) {
      if (epoch !== sessionEpoch || seq !== candleSeq || selectedSymbol() !== sym) return;
      candles.set([]);
      candlesError.set(e instanceof Error ? e.message : "K 线获取失败");
    } finally {
      if (epoch === sessionEpoch && seq === candleSeq) candlesLoading.set(false);
    }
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
        fundsError.set(fundsRes.reason instanceof Error ? fundsRes.reason.message : "资金读取失败");
      }
      if (posRes.status === "fulfilled") {
        positions.set(posRes.value);
        positionsError.set(null);
      } else {
        positionsError.set(posRes.reason instanceof Error ? posRes.reason.message : "持仓读取失败");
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
    const now = Date.now();
    const startTime = now - historyDays() * 86_400_000;
    const [openRes, histRes] = await Promise.allSettled([
      s.orders(sym),
      s.history(sym, { pageNo, cursor, startTime, endTime: now, limit: pageSize }),
    ]);
    if (epoch !== sessionEpoch || seq !== ordersSeq || selectedSymbol() !== sym) return;
    batch(() => {
      if (openRes.status === "fulfilled") {
        openOrders.set(openRes.value);
        openOrdersError.set(null);
      } else {
        openOrdersError.set(openRes.reason instanceof Error ? openRes.reason.message : "挂单读取失败");
      }
      if (histRes.status === "fulfilled") {
        historyOrders.set(histRes.value);
        historyHasNext.set(histRes.value.length >= pageSize);
        historyError.set(null);
      } else {
        historyOrders.set([]);
        historyHasNext.set(false);
        historyError.set(histRes.reason instanceof Error ? histRes.reason.message : "历史订单读取失败");
      }
      ordersLoading.set(false);
    });
  }

  async function bootstrapSession(nextSession: CfdSession, nextMode: "demo" | "live", announce?: string) {
    const epoch = ++sessionEpoch;
    // Verify read permission first as required by CFD-核心接口.md.
    const instList = await nextSession.instruments();
    if (epoch !== sessionEpoch) return;
    const firstSym = instList[0]?.symbol ?? "";
    batch(() => {
      session.set(nextSession);
      mode.set(nextMode);
      instruments.set(instList);
      selectedSymbol.set(firstSym);
      tickers.set({});
      candles.set([]);
      openOrders.set([]);
      historyOrders.set([]);
      historyCursors.set([undefined]);
      historyHasNext.set(false);
      bootError.set(null);
      quoteError.set(null);
      candlesError.set(null);
      openOrdersError.set(null);
      historyError.set(null);
      fundsError.set(null);
      positionsError.set(null);
    });
    await Promise.all([
      refreshPending(epoch),
      refreshQuotes(epoch),
      refreshAccount(epoch),
      firstSym ? refreshCandles(firstSym, interval(), candleSide(), epoch) : Promise.resolve(),
      firstSym ? refreshOrders(firstSym, epoch) : Promise.resolve(),
    ]);
    if (announce && epoch === sessionEpoch) showNotice("ok", announce);
  }

  async function refreshActiveTab() {
    const epoch = sessionEpoch;
    await refreshPending(epoch);
    const tab = activeTab();
    if (tab === "market") {
      await Promise.all([
        refreshQuotes(epoch),
        refreshCandles(selectedSymbol(), interval(), candleSide(), epoch),
        refreshAccount(epoch),
        refreshOrders(selectedSymbol(), epoch),
      ]);
    } else if (tab === "orders") {
      await refreshOrders(selectedSymbol(), epoch);
    } else {
      await refreshAccount(epoch);
    }
  }

  function handleSelectSymbol(sym: string) {
    if (!sym || sym === selectedSymbol()) return;
    batch(() => {
      selectedSymbol.set(sym);
      candles.set([]);
      openOrders.set([]);
      historyOrders.set([]);
      historyCursors.set([undefined]);
      historyHasNext.set(false);
    });
    void refreshCandles(sym, interval(), candleSide());
    void refreshOrders(sym);
  }

  function cycleSymbol(delta: 1 | -1) {
    const list = instruments();
    if (list.length < 2) return;
    const idx = list.findIndex((i) => i.symbol === selectedSymbol());
    const next = (idx + delta + list.length) % list.length;
    handleSelectSymbol(list[next].symbol);
  }

  function handleIntervalChange(next: Interval) {
    if (next === interval()) return;
    interval.set(next);
    void refreshCandles(selectedSymbol(), next, candleSide());
  }

  function handleCandleSideChange(next: Side) {
    if (next === candleSide()) return;
    candleSide.set(next);
    void refreshCandles(selectedSymbol(), interval(), next);
  }

  function handleHistoryDaysChange(days: 7 | 30) {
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

  async function afterTradeResult(result: TradeResult, fallbackTone: "ok" | "warn" = "ok") {
    if (result.status === "pending_review") {
      notice.set(null);
    } else {
      showNotice(fallbackTone, formatTradeSummary(result));
    }
    await Promise.all([
      refreshPending(),
      refreshAccount(),
      refreshOrders(selectedSymbol()),
      refreshQuotes(),
    ]);
  }

  async function executePlaceOrder() {
    const order = confirmOrder();
    if (!order || tradeBusy()) return;
    tradeBusy.set(true);
    try {
      const result = await session().place(order);
      confirmOrder.set(null);
      await afterTradeResult(result);
    } catch (e) {
      confirmOrder.set(null);
      showNotice("error", e instanceof Error ? e.message : "下单失败");
      await refreshPending();
    } finally {
      tradeBusy.set(false);
    }
  }

  async function executeCancelOrder(order: Order) {
    if (tradeBusy()) return;
    tradeBusy.set(true);
    try {
      const result = await session().cancel(order.symbol, order.orderId);
      confirmCancel.set(null);
      if (result.status === "filled") {
        showNotice("warn", `订单 ${order.orderId} 已成交，无需撤单（${formatTradeSummary(result)}）`);
      } else {
        showNotice(result.status === "pending_review" ? "warn" : "ok", formatTradeSummary(result));
      }
      await Promise.all([refreshPending(), refreshAccount(), refreshOrders(selectedSymbol())]);
    } catch (e) {
      confirmCancel.set(null);
      showNotice("error", e instanceof Error ? e.message : "撤单失败");
      await refreshPending();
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
      showNotice("error", e instanceof Error ? e.message : "平仓失败");
      await refreshPending();
    } finally {
      tradeBusy.set(false);
    }
  }

  async function executeReconcile() {
    if (tradeBusy()) return;
    tradeBusy.set(true);
    try {
      const result = await session().reconcile();
      if (!result) {
        showNotice("ok", "当前没有待核对记录");
      } else if (result.status === "pending_review") {
        showNotice("warn", "尚未匹配到最终结果。请核对订单与持仓，确认后可人工解除锁定。");
      } else {
        showNotice("ok", `核对完成：${formatTradeSummary(result)}`);
      }
      await Promise.all([refreshPending(), refreshAccount(), refreshOrders(selectedSymbol())]);
    } catch (e) {
      showNotice("error", e instanceof Error ? e.message : "重新核对失败");
    } finally {
      tradeBusy.set(false);
    }
  }

  async function executeAcknowledgeReview() {
    if (tradeBusy()) return;
    tradeBusy.set(true);
    try {
      await session().acknowledgeReview();
      ackDialogOpen.set(false);
      showNotice("ok", "已解除待核对锁定，可以继续交易操作");
      await Promise.all([refreshPending(), refreshAccount(), refreshOrders(selectedSymbol())]);
    } catch (e) {
      showNotice("error", e instanceof Error ? e.message : "解除锁定失败");
    } finally {
      tradeBusy.set(false);
    }
  }

  async function handleConnectLive(credentials: Credentials) {
    const live = createLiveSession(credentials);
    await bootstrapSession(live, "live", "已连接 Bitget 实盘 CFD 账户");
  }

  async function handleSwitchDemo() {
    const demo = createDemoSession();
    await bootstrapSession(demo, "demo", "已切换到本地模拟账户（10,000 USD）");
  }

  // Initial load on mount
  effect(() => {
    const initSession = props.initialSession ?? session();
    const initMode = props.initialMode ?? mode();
    void bootstrapSession(initSession, initMode).catch((e) => {
      bootError.set(e instanceof Error ? e.message : "初始化 CFD 会话失败");
    });
  });

  // Foreground-only polling for the visible tab (paused in background or offline).
  effect(() => {
    const state = lifecycle();
    const online = network().online;
    const tab = activeTab();
    const _wakes = wakeCount();
    if (state !== "active" || !online) return;
    if (pollMs <= 0) return;

    const timer = setInterval(() => {
      if (lifecycle() !== "active" || !network().online) return;
      if (tab === "market") {
        void refreshQuotes();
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
      void refreshActiveTab();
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
        "mod+k": () => accountDialogOpen.set(true),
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
      class="flex-1 bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
    >
      {/* Top macOS Application Bar */}
      <View class="flex-row items-center justify-between flex-wrap gap-3 px-4 py-2.5 border-b border-border bg-card">
        {/* Left: Brand + Mode Badge + Primary Nav Tabs */}
        <View class="flex-row items-center gap-4 flex-wrap">
          <View class="flex-row items-center gap-2">
            <View class="w-7 h-7 rounded-lg bg-primary items-center justify-center">
              <Text class="text-xs font-extrabold text-primary-foreground">BG</Text>
            </View>
            <View>
              <Text class="text-sm font-bold text-foreground">Bitget CFD</Text>
              <Text class="text-[10px] text-muted-foreground">单账户桌面交易终端</Text>
            </View>
          </View>

          <View
            testID="mode-pill"
            role="button"
            accessibilityLabel="切换账户或连接实盘"
            onPress={() => accountDialogOpen.set(true)}
            class="px-2.5 py-1 rounded-full border cursor-pointer"
            classList={{
              "bg-amber-500/15 border-amber-500/40": mode() === "demo",
              "bg-emerald-500/15 border-emerald-500/40": mode() === "live",
            }}
          >
            <Text
              class="text-xs font-semibold"
              classList={{
                "text-amber-500": mode() === "demo",
                "text-emerald-500": mode() === "live",
              }}
            >
              {mode() === "demo" ? "模拟账户 · 本地响应" : "实盘账户 · 已连接"}
            </Text>
          </View>

          <View role="tablist" class="flex-row items-center gap-1 rounded-lg bg-secondary/70 p-1">
            {([
              ["market", "行情", "⌘1"],
              ["orders", "订单", "⌘2"],
              ["account", "账户与持仓", "⌘3"],
            ] as const).map(([id, label, hint]) => {
              const selected = () => activeTab() === id;
              return (
                <View
                  testID={`nav-tab-${id}`}
                  role="tab"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: selected() }}
                  onPress={() => {
                    activeTab.set(id);
                    if (id === "orders") void refreshOrders(selectedSymbol());
                    if (id === "account") void refreshAccount();
                  }}
                  class="flex-row items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer transition-colors"
                  classList={{
                    "bg-card": selected(),
                    "hover:bg-card/50": !selected(),
                  }}
                >
                  <Text
                    class="text-xs font-semibold"
                    classList={{
                      "text-foreground": selected(),
                      "text-muted-foreground": !selected(),
                    }}
                  >
                    {label}
                  </Text>
                  <Text class="text-[10px] text-muted-foreground">{hint}</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Right: Equity Pill + Connection + Refresh + Theme */}
        <View class="flex-row items-center gap-2.5">
          <If when={funds()}>
            {(f) => (
              <View class="flex-row items-center gap-2 px-3 py-1 rounded-lg bg-muted/40 border border-border/70">
                <Text class="text-[11px] text-muted-foreground">权益</Text>
                <Text testID="topbar-equity" class="text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {formatMoney(f().equity)} {f().currency}
                </Text>
                <Text class="text-[11px] text-muted-foreground">可用</Text>
                <Text testID="topbar-margin-free" class="text-xs font-semibold text-emerald-500" style={{ fontVariant: ["tabular-nums"] }}>
                  {formatMoney(f().marginFree)}
                </Text>
              </View>
            )}
          </If>

          <If when={isOffline()}>
            <View testID="offline-indicator" class="px-2.5 py-1 rounded-md bg-rose-500/15 border border-rose-500/40">
              <Text class="text-xs font-semibold text-rose-500">已离线</Text>
            </View>
          </If>

          <View
            testID="topbar-connect-btn"
            role="button"
            accessibilityLabel="账户连接设置"
            onPress={() => accountDialogOpen.set(true)}
            class="px-3 py-1.5 rounded-md border border-border bg-secondary/60 hover:bg-secondary cursor-pointer"
          >
            <Text class="text-xs font-medium text-foreground">账户连接</Text>
          </View>

          <View
            testID="topbar-refresh-btn"
            role="button"
            accessibilityLabel="刷新数据"
            onPress={() => { void refreshActiveTab(); }}
            class="px-2.5 py-1.5 rounded-md bg-secondary/60 hover:bg-secondary cursor-pointer"
          >
            <Text class="text-xs font-medium text-foreground">刷新</Text>
          </View>

          <View
            testID="theme-toggle-btn"
            role="button"
            accessibilityLabel="切换深浅色主题"
            onPress={() => setColorScheme(colorScheme() === "dark" ? "light" : "dark")}
            class="px-2.5 py-1.5 rounded-md bg-secondary/60 hover:bg-secondary cursor-pointer"
          >
            <Text class="text-xs font-medium text-foreground">
              {colorScheme() === "dark" ? "浅色" : "深色"}
            </Text>
          </View>
        </View>
      </View>

      {/* Pending Review Lock Banner (Visible Across All Tabs) */}
      <If when={pendingTrade()}>
        {(p) => (
          <View
            testID="pending-review-banner"
            role="alert"
            class="flex-row items-center justify-between flex-wrap gap-3 px-4 py-2.5 bg-amber-500/15 border-b border-amber-500/40"
          >
            <View class="flex-1 min-w-[260px] gap-0.5">
              <Text class="text-xs font-bold text-amber-500">
                待核对锁定：{pendingKindLabel(p().kind)} {p().symbol}（已禁止再次提交，防止重复下单）
              </Text>
              <Text class="text-xs text-foreground">
                {p().trxId
                  ? `已获取请求号 trxId: ${p().trxId}，可点击「重新核对」查询挂单与历史订单。`
                  : p().orderId
                    ? `待核对订单号 orderId: ${p().orderId}，请点击「重新核对」或检查订单页。`
                    : p().positionId
                      ? `待核对持仓号 positionId: ${p().positionId}，请点击「重新核对」核实剩余手数。`
                      : "提交未收到交易所回执，请前往订单与持仓页人工核实，切勿重复下单。"}
              </Text>
            </View>

            <View class="flex-row items-center gap-2">
              <View
                testID="reconcile-btn"
                role="button"
                accessibilityState={{ disabled: tradeBusy() }}
                onPress={() => { void executeReconcile(); }}
                class="px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-500 cursor-pointer"
                classList={{ "opacity-50": tradeBusy() }}
              >
                <Text class="text-xs font-semibold text-white">
                  {tradeBusy() ? "核对中..." : "重新核对"}
                </Text>
              </View>
              <View
                testID="pending-goto-orders"
                role="button"
                onPress={() => {
                  activeTab.set("orders");
                  void refreshOrders(p().symbol);
                }}
                class="px-2.5 py-1.5 rounded-md bg-card border border-border hover:bg-secondary cursor-pointer"
              >
                <Text class="text-xs font-medium text-foreground">查看订单</Text>
              </View>
              <View
                testID="open-ack-review-btn"
                role="button"
                onPress={() => ackDialogOpen.set(true)}
                class="px-2.5 py-1.5 rounded-md border border-amber-500/50 hover:bg-amber-500/20 cursor-pointer"
              >
                <Text class="text-xs font-medium text-amber-500">人工核实后解锁</Text>
              </View>
            </View>
          </View>
        )}
      </If>

      {/* Action Feedback Banner */}
      <If when={notice()}>
        {(n) => (
          <View
            testID="status-notice"
            role="alert"
            class="flex-row items-center justify-between gap-3 px-4 py-2 border-b"
            classList={{
              "bg-emerald-500/10 border-emerald-500/30": n().tone === "ok",
              "bg-amber-500/10 border-amber-500/30": n().tone === "warn",
              "bg-rose-500/10 border-rose-500/30": n().tone === "error",
            }}
          >
            <Text
              class="text-xs font-medium flex-1"
              classList={{
                "text-emerald-500": n().tone === "ok",
                "text-amber-500": n().tone === "warn",
                "text-rose-500": n().tone === "error",
              }}
            >
              {n().text}
            </Text>
            <View
              testID="dismiss-notice-btn"
              role="button"
              onPress={() => notice.set(null)}
              class="px-2 py-0.5 rounded hover:bg-secondary/60 cursor-pointer"
            >
              <Text class="text-xs text-muted-foreground">关闭</Text>
            </View>
          </View>
        )}
      </If>

      {/* Boot Error Fallback or Main Workspace */}
      <If
        when={bootError()}
        else={
          <View class="flex-1 min-h-0">
            <If when={activeTab() === "market"}>
              <MarketView
                instruments={instruments}
                selectedSymbol={selectedSymbol}
                tickers={tickers}
                candles={candles}
                interval={interval}
                candleSide={candleSide}
                candlesLoading={candlesLoading}
                candlesError={candlesError}
                quoteError={quoteError}
                offline={isOffline}
                funds={funds}
                positions={positions}
                openOrders={openOrders}
                pendingTrade={pendingTrade}
                tradeBusy={tradeBusy}
                onSelectSymbol={handleSelectSymbol}
                onIntervalChange={handleIntervalChange}
                onCandleSideChange={handleCandleSideChange}
                onRetryCandles={() => { void refreshCandles(); }}
                onRefreshQuotes={() => { void refreshQuotes(); }}
                onRequestOrderConfirm={(o) => confirmOrder.set(o)}
                onRequestCancelOrder={(o) => confirmCancel.set(o)}
                onRequestClosePosition={(p) => confirmClose.set(p)}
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
                pendingTrade={pendingTrade}
                tradeBusy={tradeBusy}
                onSelectSymbol={handleSelectSymbol}
                onHistoryDaysChange={handleHistoryDaysChange}
                onPrevHistoryPage={handlePrevHistoryPage}
                onNextHistoryPage={handleNextHistoryPage}
                onRefresh={() => { void refreshOrders(selectedSymbol()); }}
                onRequestCancel={(o) => confirmCancel.set(o)}
              />
            </If>

            <If when={activeTab() === "account"}>
              <AccountView
                mode={mode}
                funds={funds}
                positions={positions}
                fundsError={fundsError}
                positionsError={positionsError}
                loading={accountLoading}
                pendingTrade={pendingTrade}
                tradeBusy={tradeBusy}
                onRefresh={() => { void refreshAccount(); }}
                onOpenConnect={() => accountDialogOpen.set(true)}
                onRequestClose={(p) => confirmClose.set(p)}
                onJumpToMarket={(sym) => {
                  handleSelectSymbol(sym);
                  activeTab.set("market");
                }}
              />
            </If>
          </View>
        }
      >
        {(err) => (
          <View testID="boot-error-view" class="flex-1 items-center justify-center p-8 gap-3">
            <Text class="text-base font-semibold text-rose-500">无法加载 CFD 账户品种</Text>
            <Text class="text-xs text-muted-foreground">{err()}</Text>
            <View class="flex-row gap-2.5 pt-2">
              <View
                role="button"
                onPress={() => { void bootstrapSession(session(), mode()); }}
                class="px-4 py-2 rounded-md bg-primary cursor-pointer"
              >
                <Text class="text-xs font-semibold text-primary-foreground">重试连接</Text>
              </View>
              <View
                role="button"
                onPress={() => accountDialogOpen.set(true)}
                class="px-4 py-2 rounded-md bg-secondary cursor-pointer"
              >
                <Text class="text-xs font-medium text-foreground">检查账户凭证</Text>
              </View>
            </View>
          </View>
        )}
      </If>

      {/* Modals */}
      <AccountDialog
        open={accountDialogOpen}
        mode={mode}
        onClose={() => accountDialogOpen.set(false)}
        onConnectLive={handleConnectLive}
        onSwitchDemo={handleSwitchDemo}
      />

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
        instrument={() => instruments().find((i) => i.symbol === confirmClose()?.symbol)}
        busy={tradeBusy}
        onCancel={() => confirmClose.set(null)}
        onConfirm={(p, q) => { void executeClosePosition(p, q); }}
      />

      <AcknowledgeReviewDialog
        pending={pendingTrade}
        open={ackDialogOpen}
        busy={tradeBusy}
        onCancel={() => ackDialogOpen.set(false)}
        onConfirm={() => { void executeAcknowledgeReview(); }}
      />
    </View>
  );
}
