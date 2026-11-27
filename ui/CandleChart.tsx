import { t as translate } from "nsh/i18n";
import { Canvas, colorScheme, effect, signal, Text, token, View } from "nsh";
import { Input, Popover } from "nsh/base";
import { minutes } from "../cfd/model";
import type { Candle, Instrument, Interval, Position, Side, Ticker } from "../cfd/model";
import { moveViewport, viewportWindow } from "./chartHistory";
import type { Viewport } from "./chartHistory";
import { formatFixed, formatShortDateTime, formatSignedMoney } from "./format";
import { LucideIcon } from "./Icons";

export interface ProtectionDraft {
  position: Position;
  kind: "tp" | "sl";
  price: string;
}

export interface CandleChartProps {
  symbol: () => string;
  instrument: () => { digits: string; rule?: Instrument } | undefined;
  ticker: () => Ticker | undefined;
  candles: () => Candle[];
  interval: () => Interval;
  viewport: () => Viewport;
  setViewport: (v: Viewport) => void;
  positions: () => Position[];
  qty: () => string;
  setQty: (value: string) => void;
  fullscreen: () => boolean;
  onFullscreen: (value: boolean) => void;
  paging: () => boolean;
  pageError: () => string | null;
  exhausted: () => boolean;
  onOlder: () => void;
  onTrade: (side: Side, price?: string) => void;
  onProtect: (draft: ProtectionDraft) => void;
  onClosePosition: (position: Position) => void;
  snapPrice: (value: number) => string;
  loading: () => boolean;
  error: () => string | null;
  onIntervalChange: (interval: Interval) => void;
  onRetry: () => void;
}

const INTERVALS: Interval[] = ["1m", "5m", "15m", "30m", "1h", "4h", "1d"];
const PAD_LEFT = 8;
const PAD_RIGHT = 76;
const PAD_TOP = 14;
const PAD_BOTTOM = 24;

interface PriceScale {
  pMin: number;
  pMax: number;
}

interface QuickOrderState {
  y: number;
  price: string;
  orderType: "limit" | "market";
}

interface DragPreview {
  position: Position;
  kind: "tp" | "sl";
  price: string;
  y: number;
  isAdjust: boolean;
}

type ChartGesture =
  | { mode: "pan"; startPageX: number; startPageY: number; first: Viewport; moved: boolean }
  | {
      mode: "protect-pending" | "protect";
      position: Position;
      lockedKind?: "tp" | "sl";
      isAdjust: boolean;
      startPageX: number;
      startPageY: number;
      anchorY: number;
      panFirst: Viewport;
      scale: PriceScale;
    };

function formatAxisTime(ts: number, interval: Interval, spansDays: boolean): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (interval === "1d") return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (spansDays) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function estimatePnl(position: Position, targetPrice: number, contractSize?: string): number | null {
  const cs = Number(contractSize);
  const qty = Number(position.qty);
  const open = Number(position.openPrice);
  if (!Number.isFinite(cs) || cs <= 0 || !Number.isFinite(qty) || !Number.isFinite(open) || !Number.isFinite(targetPrice)) {
    return null;
  }
  const diff = position.side === "buy" ? targetPrice - open : open - targetPrice;
  return diff * qty * cs;
}

export function CandleChart(props: CandleChartProps) {
  const hoveredIndex = signal<number | null>(null);
  const hoverPos = signal<{ x: number; y: number } | null>(null);
  const axisHover = signal(false);
  const chartWidth = signal(0);
  const chartHeight = signal(0);
  const quickOrder = signal<QuickOrderState | null>(null);
  const dragPreview = signal<DragPreview | null>(null);

  const plotWidth = () => Math.max(1, chartWidth() - PAD_LEFT - PAD_RIGHT);
  const plotHeight = () => Math.max(1, chartHeight() - PAD_TOP - PAD_BOTTOM);
  const digits = () => Number(props.instrument()?.digits ?? "2");
  const contractSize = () => props.instrument()?.rule?.contractSize;

  let gesture: ChartGesture | undefined;

  effect(() => {
    props.symbol();
    props.interval();
    gesture = undefined;
    quickOrder.set(null);
    dragPreview.set(null);
    hoveredIndex.set(null);
    hoverPos.set(null);
  });

  const windowInfo = () => viewportWindow(props.candles(), props.viewport());

  // Continuous seamless prefetching when panned close to the left historical edge.
  effect(() => {
    const rows = props.candles();
    const vp = props.viewport();
    const paging = props.paging();
    const exhausted = props.exhausted();
    const pageError = props.pageError();
    if (!rows.length || paging || exhausted || pageError) return;
    const win = viewportWindow(rows, vp);
    const buffer = Math.min(30, Math.max(12, Math.round(win.viewCount * 0.5)));
    if ((vp.first !== null && win.viewStart < buffer) || (rows.length < Math.floor(win.viewCount) && win.viewStart <= 0)) {
      props.onOlder();
    }
  });

  function computeScale(): PriceScale {
    const activeDrag = dragPreview();
    if (activeDrag && gesture && gesture.mode === "protect") {
      return gesture.scale;
    }
    const rows = props.candles();
    const win = windowInfo();
    let low = Infinity;
    let high = -Infinity;
    if (win.visibleCount > 0) {
      for (let i = win.firstIndex; i <= win.lastIndex; i++) {
        const hi = Number(rows[i][2]);
        const lo = Number(rows[i][3]);
        if (hi > high) high = hi;
        if (lo < low) low = lo;
      }
    } else if (rows.length > 0) {
      const ref = rows[Math.max(0, Math.min(rows.length - 1, win.firstIndex))];
      high = Number(ref[2]);
      low = Number(ref[3]);
    } else {
      return { pMin: 0, pMax: 1 };
    }

    const span = high - low;
    const mid = (high + low) / 2;
    const livePrice = Number(props.ticker()?.ask1);
    if (
      Number.isFinite(livePrice) &&
      win.lastIndex >= rows.length - 1 &&
      Math.abs(livePrice - mid) <= Math.max(span * 2, mid * 0.015)
    ) {
      if (livePrice > high) high = livePrice;
      if (livePrice < low) low = livePrice;
    }
    // Never include TP/SL prices in the Y-axis scale so distant protection levels never squash K-lines.
    const nextSpan = high - low;
    const pad = (nextSpan || Math.max(high * 0.002, 0.01)) * 0.12;
    return { pMin: low - pad, pMax: high + pad };
  }

  function yForPrice(price: number, scale: PriceScale): number {
    return PAD_TOP + ((scale.pMax - price) / Math.max(1e-9, scale.pMax - scale.pMin)) * plotHeight();
  }

  function priceForY(y: number, scale: PriceScale): number {
    return scale.pMax - ((scale.pMax - scale.pMin) * (y - PAD_TOP)) / Math.max(1, plotHeight());
  }

  function inPlotY(y: number): boolean {
    return y >= PAD_TOP - 2 && y <= PAD_TOP + plotHeight() + 2;
  }

  function resolveProtectKind(position: Position, targetPrice: number, lockedKind?: "tp" | "sl"): "tp" | "sl" {
    if (lockedKind) return lockedKind;
    const quote = props.ticker();
    const ref = position.side === "buy"
      ? (quote ? Number(quote.bid1) : Number(position.openPrice))
      : (quote ? Number(quote.ask1) : Number(position.openPrice));
    return position.side === "buy" ? (targetPrice >= ref ? "tp" : "sl") : (targetPrice <= ref ? "tp" : "sl");
  }

  function updateViewport(v: Viewport, movingBack: boolean) {
    props.setViewport(v);
    if (movingBack && !props.pageError() && !props.exhausted()) {
      const win = viewportWindow(props.candles(), v);
      const buffer = Math.min(35, Math.max(15, Math.round(win.viewCount * 0.55)));
      if (win.viewStart < buffer) props.onOlder();
    }
  }

  function makePanAnchor(): Viewport {
    const rows = props.candles();
    const vp = props.viewport();
    const win = viewportWindow(rows, vp);
    if (vp.first === null && win.rightBlank > 1e-6) {
      return { first: null, offset: win.rightBlank, count: win.viewCount };
    }
    if (vp.first === null) {
      return { first: null, count: win.viewCount };
    }
    const baseIdx = Math.max(0, Math.min(rows.length - 1, Math.floor(win.viewStart)));
    const frac = win.viewStart - baseIdx;
    return {
      first: rows[baseIdx]?.[0] ?? null,
      ...(Math.abs(frac) > 1e-6 ? { offset: frac } : {}),
      count: win.viewCount,
    };
  }

  function beginPan(pageX: number, pageY: number) {
    gesture = { mode: "pan", startPageX: pageX, startPageY: pageY, first: makePanAnchor(), moved: false };
  }

  function beginProtectGesture(
    position: Position,
    anchorPrice: number,
    pageX: number,
    pageY: number,
    lockedKind?: "tp" | "sl",
  ) {
    const scale = computeScale();
    const anchorY = Math.max(PAD_TOP, Math.min(PAD_TOP + plotHeight(), yForPrice(anchorPrice, scale)));
    gesture = {
      mode: "protect-pending",
      position,
      lockedKind,
      isAdjust: lockedKind !== undefined,
      startPageX: pageX,
      startPageY: pageY,
      anchorY,
      panFirst: makePanAnchor(),
      scale,
    };
  }

  function beginCanvasTouch(localX: number, localY: number, pageX: number, pageY: number) {
    if (localX < PAD_LEFT || localX > chartWidth() - PAD_RIGHT || localY < PAD_TOP || localY > chartHeight() - PAD_BOTTOM) {
      return;
    }
    if (quickOrder()) quickOrder.set(null);
    const scale = computeScale();
    const hitTolerance = 7;
    // Hit-test existing TP/SL lines first so they can be re-dragged directly from the line itself.
    for (const pos of props.positions()) {
      for (const [kind, raw] of [["tp", pos.takeProfit], ["sl", pos.stopLoss]] as const) {
        if (!raw || Number(raw) <= 0) continue;
        const priceNum = Number(raw);
        const lineY = yForPrice(priceNum, scale);
        if (inPlotY(lineY) && Math.abs(localY - lineY) <= hitTolerance) {
          beginProtectGesture(pos, priceNum, pageX, pageY, kind);
          return;
        }
      }
    }
    // Hit-test position entry lines for vertical TP/SL dragging.
    for (const pos of props.positions()) {
      const openNum = Number(pos.openPrice);
      const lineY = yForPrice(openNum, scale);
      if (inPlotY(lineY) && Math.abs(localY - lineY) <= hitTolerance) {
        beginProtectGesture(pos, openNum, pageX, pageY, undefined);
        return;
      }
    }
    beginPan(pageX, pageY);
  }

  function moveGesture(pageX: number, pageY: number) {
    if (!gesture) return;
    const dx = pageX - gesture.startPageX;
    const dy = pageY - gesture.startPageY;

    if (gesture.mode === "protect-pending") {
      if (Math.hypot(dx, dy) < 5) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.25) {
        gesture = {
          mode: "pan",
          startPageX: gesture.startPageX,
          startPageY: gesture.startPageY,
          first: gesture.panFirst,
          moved: true,
        };
      } else {
        gesture.mode = "protect";
      }
    }

    if (gesture.mode === "protect") {
      const clampedY = Math.max(PAD_TOP, Math.min(PAD_TOP + plotHeight(), gesture.anchorY + dy));
      const rawPrice = priceForY(clampedY, gesture.scale);
      const snapped = props.snapPrice(rawPrice);
      const kind = resolveProtectKind(gesture.position, Number(snapped), gesture.lockedKind);
      dragPreview.set({
        position: gesture.position,
        kind,
        price: snapped,
        y: clampedY,
        isAdjust: gesture.isAdjust,
      });
      return;
    }

    if (gesture.mode !== "pan") return;
    if (!gesture.moved && Math.hypot(dx, dy) < 3) return;
    gesture.moved = true;
    const shift = (-dx * gesture.first.count) / plotWidth();
    updateViewport(moveViewport(props.candles(), gesture.first, shift), shift < 0);
  }

  function endGesture(pageX: number, pageY: number) {
    if (!gesture) return;
    moveGesture(pageX, pageY);
    const active = gesture;
    const preview = dragPreview();
    gesture = undefined;
    dragPreview.set(null);
    if (active.mode === "protect" && preview) {
      props.onProtect({
        position: preview.position,
        kind: preview.kind,
        price: preview.price,
      });
    }
  }

  function cancelGesture() {
    gesture = undefined;
    dragPreview.set(null);
  }

  function handleSurfaceMove(x: number, y: number) {
    if (gesture) return;
    const rows = props.candles();
    const w = chartWidth();
    const h = chartHeight();
    if (!rows.length || w <= PAD_LEFT + PAD_RIGHT || h <= PAD_TOP + PAD_BOTTOM) {
      hoveredIndex.set(null);
      hoverPos.set(null);
      return;
    }
    if (x < PAD_LEFT || x > w - PAD_RIGHT + 14 || y < PAD_TOP || y > h - PAD_BOTTOM) {
      if (!axisHover()) {
        hoveredIndex.set(null);
        hoverPos.set(null);
      }
      return;
    }
    const win = windowInfo();
    const stepX = plotWidth() / win.viewCount;
    const rawIndex = Math.floor(win.viewStart + (x - PAD_LEFT) / stepX);
    hoveredIndex.set(rawIndex >= 0 && rawIndex < rows.length ? rawIndex : null);
    if (!axisHover() && !quickOrder()) {
      hoverPos.set({ x: Math.min(x, w - PAD_RIGHT), y });
    }
  }

  const activeCandle = () => {
    const rows = props.candles();
    if (!rows.length) return null;
    const idx = hoveredIndex();
    if (idx !== null && idx >= 0 && idx < rows.length) return rows[idx];
    const win = windowInfo();
    if (win.lastIndex >= 0 && win.lastIndex < rows.length) return rows[win.lastIndex];
    return rows[rows.length - 1];
  };

  // Right-axis `+` button Y position and snapped price.
  const activeAxisTarget = () => {
    const rows = props.candles();
    const h = chartHeight();
    const w = chartWidth();
    if (!rows.length || h < 80 || w < 140) return null;
    const scale = computeScale();
    const qo = quickOrder();
    if (qo) {
      const yFromPrice = qo.orderType === "limit" && Number.isFinite(Number(qo.price))
        ? yForPrice(Number(qo.price), scale)
        : qo.y;
      const y = Math.max(PAD_TOP + 10, Math.min(PAD_TOP + plotHeight() - 10, yFromPrice));
      return { y, price: qo.price, hovered: true };
    }
    const hp = hoverPos();
    if (hp && hp.y >= PAD_TOP && hp.y <= PAD_TOP + plotHeight()) {
      const y = Math.max(PAD_TOP + 10, Math.min(PAD_TOP + plotHeight() - 10, hp.y));
      return { y, price: props.snapPrice(priceForY(hp.y, scale)), hovered: true };
    }
    const live = Number(props.ticker()?.ask1);
    const fallbackPrice = Number.isFinite(live) ? live : Number(rows[rows.length - 1][4]);
    const y = Math.max(PAD_TOP + 10, Math.min(PAD_TOP + plotHeight() - 10, yForPrice(fallbackPrice, scale)));
    return { y, price: props.snapPrice(fallbackPrice), hovered: false };
  };

  // Compute positioned overlay pills (positions + visible TP/SL) with anti-overlap spacing.
  interface OverlayPill {
    id: string;
    kind: "position" | "tp" | "sl";
    position: Position;
    price: number;
    priceText: string;
    y: number;
    top: number;
    estPnl: number | null;
  }

  const overlayPills = (): OverlayPill[] => {
    const rows = props.candles();
    if (!rows.length || chartHeight() < 80) return [];
    const scale = computeScale();
    const items: OverlayPill[] = [];
    for (const pos of props.positions()) {
      const openNum = Number(pos.openPrice);
      const openY = yForPrice(openNum, scale);
      if (inPlotY(openY)) {
        items.push({
          id: `pos-${pos.positionId}`,
          kind: "position",
          position: pos,
          price: openNum,
          priceText: formatFixed(pos.openPrice, digits()),
          y: openY,
          top: 0,
          estPnl: null,
        });
      }
      for (const [kind, raw] of [["tp", pos.takeProfit], ["sl", pos.stopLoss]] as const) {
        if (!raw || Number(raw) <= 0) continue;
        const pNum = Number(raw);
        const py = yForPrice(pNum, scale);
        if (!inPlotY(py)) continue;
        items.push({
          id: `${kind}-${pos.positionId}`,
          kind,
          position: pos,
          price: pNum,
          priceText: formatFixed(raw, digits()),
          y: py,
          top: 0,
          estPnl: estimatePnl(pos, pNum, contractSize()),
        });
      }
    }
    items.sort((a, b) => a.y - b.y);
    const minTop = PAD_TOP + 2;
    const maxBottom = PAD_TOP + plotHeight() - 2;
    let cursor = minTop;
    for (const item of items) {
      const h = item.kind === "position" ? 24 : 21;
      item.top = Math.max(cursor, Math.min(maxBottom - h, item.y - h / 2));
      cursor = item.top + h + 3;
    }
    return items;
  };

  function submitQuickOrder(side: Side) {
    const qo = quickOrder();
    if (!qo) return;
    const price = qo.orderType === "limit" ? qo.price.trim() : undefined;
    quickOrder.set(null);
    props.onTrade(side, price);
  }

  return (
    <View class="flex-1 min-h-0 bg-background">
      {/* Clean Single-Row Chart Toolbar */}
      <View class="flex-row items-center justify-between flex-wrap gap-2 px-3 py-1.5 border-b border-border/70">
        <View class="flex-row items-center gap-0.5">
          {INTERVALS.map((iv) => {
            const active = () => props.interval() === iv;
            return (
              <View
                testID={`interval-${iv}`}
                role="button"
                accessibilityLabel={translate("chart.interval", { iv })}
                accessibilityState={{ selected: active() }}
                onPress={() => props.onIntervalChange(iv)}
                class="px-2 py-0.5 rounded cursor-pointer transition-colors"
                classList={{
                  "bg-secondary text-foreground": active(),
                  "hover:bg-secondary/50": !active(),
                }}
              >
                <Text
                  class="text-[11px] font-semibold"
                  classList={{
                    "text-foreground": active(),
                    "text-muted-foreground": !active(),
                  }}
                >
                  {iv}
                </Text>
              </View>
            );
          })}
        </View>

        <View class="flex-row items-center gap-2.5 flex-wrap">
          <If
            when={activeCandle()}
            else={<Text class="text-[11px] text-muted-foreground">{translate("chart.waiting")}</Text>}
          >
            {(c) => {
              const up = () => Number(c()[4]) >= Number(c()[1]);
              return (
                <View class="flex-row items-center flex-wrap gap-2">
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {formatShortDateTime(c()[0])}
                  </Text>
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {translate("chart.open")}{" "}<Text class="text-foreground font-medium">{formatFixed(c()[1], digits())}</Text>
                  </Text>
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {translate("chart.high")}{" "}<Text class="text-emerald-500 font-medium">{formatFixed(c()[2], digits())}</Text>
                  </Text>
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {translate("chart.low")}{" "}<Text class="text-rose-500 font-medium">{formatFixed(c()[3], digits())}</Text>
                  </Text>
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {translate("chart.close")}{" "}
                    <Text
                      class="font-semibold"
                      classList={{ "text-emerald-500": up(), "text-rose-500": !up() }}
                    >
                      {formatFixed(c()[4], digits())}
                    </Text>
                  </Text>
                </View>
              );
            }}
          </If>
          <Text class="text-[10px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
            {props.loading()
              ? translate("common.refreshing")
              : translate("chart.barCount", { visible: Math.min(props.candles().length, Math.max(0, Math.round(windowInfo().viewCount - windowInfo().rightBlank))), total: props.candles().length })}
          </Text>
          <View
            testID="chart-fullscreen"
            role="button"
            tooltip={props.fullscreen() ? translate("chart.exitFullscreen") : translate("chart.viewFullscreen")}
            accessibilityLabel={props.fullscreen() ? translate("chart.exitFullscreen") : translate("chart.fullscreen")}
            onPress={() => props.onFullscreen(!props.fullscreen())}
            class="flex-row items-center gap-1 rounded bg-secondary hover:bg-secondary/80 px-2 py-0.5 cursor-pointer transition-colors"
          >
            <LucideIcon name={props.fullscreen() ? "minimize-2" : "maximize-2"} size={11} tone="foreground" />
            <Text class="text-[11px] font-medium text-foreground">{props.fullscreen() ? translate("chart.exitFullscreen") : translate("chart.fullscreen")}</Text>
          </View>
        </View>
      </View>

      {/* Main Chart Surface */}
      <View
        class="flex-1 min-h-[260px] relative overflow-hidden"
        onMouseMove={(e) => handleSurfaceMove(e.position.x, e.position.y)}
        onMouseLeave={() => {
          axisHover.set(false);
          hoveredIndex.set(null);
          if (!quickOrder()) hoverPos.set(null);
        }}
      >
        <If
          when={!props.candles().length && props.error()}
          else={
            <If
              when={props.candles().length > 0}
              else={
                <View class="flex-1 items-center justify-center p-4 gap-1.5">
                  <Text class="text-xs text-muted-foreground">
                    {props.loading() ? translate("chart.loading") : translate("chart.empty")}
                  </Text>
                </View>
              }
            >
              <Canvas
                testID="kline-canvas"
                class="flex-1 w-full h-full cursor-crosshair"
                onLayout={(e) => {
                  chartWidth.set(e.bounds.size.width);
                  chartHeight.set(e.bounds.size.height);
                }}
                role="button"
                accessibilityLabel={translate("chart.tradeAccessibility")}
                onTouchStart={(e) => beginCanvasTouch(e.locationX, e.locationY, e.pageX, e.pageY)}
                onTouchMove={(e) => moveGesture(e.pageX, e.pageY)}
                onTouchEnd={(e) => endGesture(e.pageX, e.pageY)}
                onTouchCancel={cancelGesture}
                onWheel={(e) => {
                  if (gesture) return;
                  const unit = e.deltaMode === "lines" ? 24 : 1;
                  const dx = e.delta.x * unit;
                  const dy = e.delta.y * unit;
                  if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 0.5) {
                    const shift = (dx * windowInfo().viewCount) / plotWidth();
                    updateViewport(moveViewport(props.candles(), props.viewport(), shift), shift < 0);
                    return;
                  }
                  if (!dy) return;
                  const scale = Math.exp(Math.max(-0.85, Math.min(0.85, dy / 180)));
                  const anchor = (e.position.x - PAD_LEFT) / plotWidth();
                  updateViewport(moveViewport(props.candles(), props.viewport(), 0, scale, anchor), dy > 0);
                }}
                draw={(cx, size) => {
                  const rows = props.candles();
                  const win = windowInfo();
                  const isDark = colorScheme() === "dark";
                  const d = digits();
                  const w = size.width;
                  const h = size.height;
                  cx.clearRect(0, 0, w, h);
                  if (!rows.length || w < 80 || h < 60) return;

                  const plotW = Math.max(1, w - PAD_LEFT - PAD_RIGHT);
                  const plotH = Math.max(1, h - PAD_TOP - PAD_BOTTOM);
                  const scale = computeScale();
                  const { pMin, pMax } = scale;
                  const yFor = (price: number) => PAD_TOP + ((pMax - price) / Math.max(1e-9, pMax - pMin)) * plotH;
                  const stepX = plotW / win.viewCount;
                  const xForSlot = (barIndex: number) => PAD_LEFT + (barIndex - win.viewStart + 0.5) * stepX;

                  const gridColor = isDark ? "rgba(255,255,255,0.055)" : "rgba(15,23,42,0.065)";
                  const axisBorderColor = token("border") || (isDark ? "rgba(255,255,255,0.09)" : "rgba(15,23,42,0.1)");
                  const axisColor = token("muted-foreground") || (isDark ? "#94A3B8" : "#64748B");
                  const bullColor = "#10B981";
                  const bearColor = "#F43F5E";
                  const accentBlue = token("primary") || "#3B82F6";

                  const livePrice = Number(props.ticker()?.ask1);
                  const liveY = Number.isFinite(livePrice) ? yFor(livePrice) : NaN;
                  const occupiedAxisYs: number[] = [];
                  if (Number.isFinite(liveY) && liveY >= PAD_TOP && liveY <= PAD_TOP + plotH) occupiedAxisYs.push(liveY);
                  for (const pos of props.positions()) {
                    for (const raw of [pos.openPrice, pos.takeProfit, pos.stopLoss]) {
                      if (!raw || Number(raw) <= 0) continue;
                      const py = yFor(Number(raw));
                      if (py >= PAD_TOP && py <= PAD_TOP + plotH) occupiedAxisYs.push(py);
                    }
                  }
                  const activePreview = dragPreview();
                  const activeQo = quickOrder();
                  const activeHp = hoverPos();
                  if (activePreview) occupiedAxisYs.push(activePreview.y);
                  else if (activeQo && activeQo.orderType === "limit" && Number.isFinite(Number(activeQo.price))) {
                    const qy = yFor(Number(activeQo.price));
                    if (qy >= PAD_TOP && qy <= PAD_TOP + plotH) occupiedAxisYs.push(qy);
                  } else if (activeHp && activeHp.y >= PAD_TOP && activeHp.y <= PAD_TOP + plotH) {
                    occupiedAxisYs.push(activeHp.y);
                  }

                  // Horizontal gridlines & right price axis ticks
                  cx.font = "500 10px -apple-system, BlinkMacSystemFont, sans-serif";
                  cx.fontVariantNumeric = "tabular-nums";
                  cx.textAlign = "left";
                  cx.textBaseline = "middle";
                  const gridRows = 5;
                  for (let i = 0; i <= gridRows; i++) {
                    const y = PAD_TOP + (plotH * i) / gridRows;
                    const priceVal = pMax - ((pMax - pMin) * i) / gridRows;
                    cx.beginPath();
                    cx.strokeStyle = gridColor;
                    cx.lineWidth = 1;
                    cx.moveTo(PAD_LEFT, Math.round(y) + 0.5);
                    cx.lineTo(w - PAD_RIGHT, Math.round(y) + 0.5);
                    cx.stroke();

                    if (!occupiedAxisYs.some((oy) => Math.abs(y - oy) < 15)) {
                      cx.fillStyle = axisColor;
                      cx.fillText(priceVal.toFixed(d), w - PAD_RIGHT + 6, y);
                    }
                  }

                  // Vertical gridlines & smart time labels (including extrapolated right blank space)
                  const minLabelPx = props.interval() === "1d" ? 72 : 96;
                  const labelStep = Math.max(1, Math.ceil(minLabelPx / Math.max(1, stepX)));
                  const firstBar = Math.floor(win.viewStart);
                  const lastBar = Math.ceil(win.viewStart + win.viewCount);
                  const firstTick = Math.ceil(firstBar / labelStep) * labelStep;
                  const barMs = minutes[props.interval()] * 60000;
                  const lastKnownTime = Number(rows[rows.length - 1][0]);
                  const firstVisibleTime = rows[Math.max(0, win.firstIndex)] ? Number(rows[Math.max(0, win.firstIndex)][0]) : lastKnownTime;
                  const lastVisibleTime = rows[Math.max(0, win.lastIndex)] ? Number(rows[Math.max(0, win.lastIndex)][0]) : lastKnownTime;
                  const spansDays = new Date(firstVisibleTime).toDateString() !== new Date(lastVisibleTime).toDateString();

                  cx.textAlign = "center";
                  cx.textBaseline = "top";
                  for (let i = firstTick; i <= lastBar; i += labelStep) {
                    const x = xForSlot(i);
                    if (x < PAD_LEFT + 18 || x > w - PAD_RIGHT - 18) continue;
                    const ts = i >= 0 && i < rows.length
                      ? Number(rows[i][0])
                      : i >= rows.length
                        ? lastKnownTime + (i - (rows.length - 1)) * barMs
                        : Number(rows[0][0]) + i * barMs;
                    cx.beginPath();
                    cx.strokeStyle = gridColor;
                    cx.lineWidth = 1;
                    cx.moveTo(Math.round(x) + 0.5, PAD_TOP);
                    cx.lineTo(Math.round(x) + 0.5, PAD_TOP + plotH);
                    cx.stroke();

                    cx.fillStyle = axisColor;
                    cx.fillText(formatAxisTime(ts, props.interval(), spansDays), x, PAD_TOP + plotH + 6);
                  }

                  // Right & bottom axis border lines
                  cx.beginPath();
                  cx.strokeStyle = axisBorderColor;
                  cx.lineWidth = 1;
                  cx.moveTo(w - PAD_RIGHT + 0.5, PAD_TOP);
                  cx.lineTo(w - PAD_RIGHT + 0.5, PAD_TOP + plotH);
                  cx.moveTo(PAD_LEFT, PAD_TOP + plotH + 0.5);
                  cx.lineTo(w - PAD_RIGHT, PAD_TOP + plotH + 0.5);
                  cx.stroke();

                  // Clipped Plot Area: Candlesticks + Lines
                  cx.save();
                  cx.beginPath();
                  cx.rect(PAD_LEFT, PAD_TOP, plotW, plotH);
                  cx.clip();

                  // Keep inter-candle gap tight (<= 4px) even when zoomed far in.
                  const gap = stepX <= 3 ? Math.max(0.5, stepX * 0.2) : Math.min(4, Math.max(1.5, stepX * 0.24));
                  const bodyW = Math.max(1.5, stepX - gap);
                  const wickW = stepX >= 18 ? 1.5 : stepX >= 8 ? 1.25 : 1;
                  const hIdx = hoveredIndex();
                  const drawStart = Math.max(0, Math.floor(win.viewStart) - 1);
                  const drawEnd = Math.min(rows.length - 1, Math.ceil(win.viewStart + win.viewCount));

                  for (let i = drawStart; i <= drawEnd; i++) {
                    const row = rows[i];
                    const o = Number(row[1]);
                    const hi = Number(row[2]);
                    const lo = Number(row[3]);
                    const cl = Number(row[4]);
                    const bull = cl >= o;
                    const color = bull ? bullColor : bearColor;
                    const xCenter = xForSlot(i);
                    const xLine = Math.round(xCenter) + 0.5;
                    const yHigh = yFor(hi);
                    const yLow = yFor(lo);
                    const yOpen = yFor(o);
                    const yClose = yFor(cl);
                    const top = Math.min(yOpen, yClose);
                    const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));

                    if (hIdx === i) {
                      cx.fillStyle = isDark ? "rgba(255,255,255,0.045)" : "rgba(15,23,42,0.045)";
                      cx.fillRect(xCenter - stepX / 2, PAD_TOP, stepX, plotH);
                    }

                    cx.beginPath();
                    cx.strokeStyle = color;
                    cx.lineWidth = wickW;
                    cx.moveTo(xLine, yHigh);
                    cx.lineTo(xLine, yLow);
                    cx.stroke();

                    cx.fillStyle = color;
                    cx.fillRect(xCenter - bodyW / 2, top, bodyW, bodyH);
                  }

                  // Live price dashed reference line
                  if (Number.isFinite(livePrice) && liveY >= PAD_TOP && liveY <= PAD_TOP + plotH) {
                    const latestRow = rows[rows.length - 1];
                    const liveBull = !latestRow || Number(latestRow[4]) >= Number(latestRow[1]);
                    const liveTone = liveBull ? bullColor : bearColor;
                    cx.save();
                    cx.beginPath();
                    cx.setLineDash([4, 3]);
                    cx.strokeStyle = liveTone;
                    cx.lineWidth = 1;
                    cx.moveTo(PAD_LEFT, Math.round(liveY) + 0.5);
                    cx.lineTo(w - PAD_RIGHT, Math.round(liveY) + 0.5);
                    cx.stroke();
                    cx.restore();
                  }

                  // Position entry lines & visible TP/SL lines
                  const preview = dragPreview();
                  for (const pos of props.positions()) {
                    const entryY = yFor(Number(pos.openPrice));
                    const sideColor = pos.side === "buy" ? bullColor : bearColor;
                    if (entryY >= PAD_TOP && entryY <= PAD_TOP + plotH) {
                      cx.save();
                      cx.beginPath();
                      cx.strokeStyle = sideColor;
                      cx.globalAlpha = 0.85;
                      cx.lineWidth = 1.5;
                      cx.moveTo(PAD_LEFT, Math.round(entryY) + 0.5);
                      cx.lineTo(w - PAD_RIGHT, Math.round(entryY) + 0.5);
                      cx.stroke();
                      cx.restore();
                    }

                    for (const [kind, raw, color] of [
                      ["tp", pos.takeProfit, bullColor],
                      ["sl", pos.stopLoss, bearColor],
                    ] as const) {
                      if (!raw || Number(raw) <= 0) continue;
                      const py = yFor(Number(raw));
                      if (py < PAD_TOP || py > PAD_TOP + plotH) continue;
                      const isBeingDragged = preview && preview.position.positionId === pos.positionId && preview.kind === kind;
                      cx.save();
                      cx.beginPath();
                      cx.setLineDash([5, 4]);
                      cx.strokeStyle = color;
                      cx.globalAlpha = isBeingDragged ? 0.35 : 0.9;
                      cx.lineWidth = 1.25;
                      cx.moveTo(PAD_LEFT, Math.round(py) + 0.5);
                      cx.lineTo(w - PAD_RIGHT, Math.round(py) + 0.5);
                      cx.stroke();
                      cx.restore();
                    }
                  }

                  // Active TP/SL drag preview shading + crisp dashed line
                  if (preview) {
                    const tone = preview.kind === "tp" ? bullColor : bearColor;
                    const entryY = Math.max(PAD_TOP, Math.min(PAD_TOP + plotH, yFor(Number(preview.position.openPrice))));
                    const bandTop = Math.min(entryY, preview.y);
                    const bandH = Math.abs(preview.y - entryY);
                    cx.save();
                    cx.fillStyle = preview.kind === "tp" ? "rgba(16,185,129,0.09)" : "rgba(244,63,94,0.09)";
                    cx.fillRect(PAD_LEFT, bandTop, plotW, bandH);
                    cx.beginPath();
                    cx.setLineDash([6, 3]);
                    cx.strokeStyle = tone;
                    cx.lineWidth = 1.6;
                    cx.moveTo(PAD_LEFT, Math.round(preview.y) + 0.5);
                    cx.lineTo(w - PAD_RIGHT, Math.round(preview.y) + 0.5);
                    cx.stroke();
                    cx.restore();
                  }

                  // Quick-order limit preview line while popover is open
                  const qo = quickOrder();
                  if (qo && qo.orderType === "limit" && Number.isFinite(Number(qo.price))) {
                    const qy = yFor(Number(qo.price));
                    if (qy >= PAD_TOP && qy <= PAD_TOP + plotH) {
                      cx.save();
                      cx.beginPath();
                      cx.setLineDash([4, 3]);
                      cx.strokeStyle = accentBlue;
                      cx.lineWidth = 1.25;
                      cx.moveTo(PAD_LEFT, Math.round(qy) + 0.5);
                      cx.lineTo(w - PAD_RIGHT, Math.round(qy) + 0.5);
                      cx.stroke();
                      cx.restore();
                    }
                  }

                  // Crosshair guide lines
                  const hp = hoverPos();
                  if (!preview && hp && hp.y >= PAD_TOP && hp.y <= PAD_TOP + plotH) {
                    cx.save();
                    cx.setLineDash([2, 3]);
                    cx.strokeStyle = isDark ? "rgba(226,232,240,0.3)" : "rgba(15,23,42,0.26)";
                    cx.lineWidth = 1;
                    cx.beginPath();
                    if (hIdx !== null) {
                      const xCenter = xForSlot(hIdx);
                      cx.moveTo(Math.round(xCenter) + 0.5, PAD_TOP);
                      cx.lineTo(Math.round(xCenter) + 0.5, PAD_TOP + plotH);
                    }
                    cx.moveTo(PAD_LEFT, Math.round(hp.y) + 0.5);
                    cx.lineTo(w - PAD_RIGHT, Math.round(hp.y) + 0.5);
                    cx.stroke();
                    cx.restore();
                  }

                  cx.restore(); // End plot clip

                  // Helper for right-axis price tags
                  const drawAxisTag = (y: number, text: string, bg: string, fg: string, border?: string) => {
                    const clampedY = Math.max(PAD_TOP + 8, Math.min(PAD_TOP + plotH - 8, y));
                    const tagW = PAD_RIGHT - 6;
                    const tagH = 18;
                    cx.save();
                    cx.fillStyle = bg;
                    cx.beginPath();
                    cx.roundRect(w - PAD_RIGHT + 3, clampedY - tagH / 2, tagW, tagH, 4);
                    cx.fill();
                    if (border) {
                      cx.strokeStyle = border;
                      cx.lineWidth = 1;
                      cx.stroke();
                    }
                    cx.fillStyle = fg;
                    cx.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
                    cx.fontVariantNumeric = "tabular-nums";
                    cx.textAlign = "left";
                    cx.textBaseline = "middle";
                    cx.fillText(text, w - PAD_RIGHT + 7, clampedY + 0.5);
                    cx.restore();
                  };

                  // Right-axis tags for visible positions & TP/SL
                  for (const pos of props.positions()) {
                    const entryY = yFor(Number(pos.openPrice));
                    const sideColor = pos.side === "buy" ? bullColor : bearColor;
                    if (entryY >= PAD_TOP && entryY <= PAD_TOP + plotH) {
                      drawAxisTag(
                        entryY,
                        formatFixed(pos.openPrice, d),
                        isDark ? "#0F172A" : "#FFFFFF",
                        sideColor,
                        sideColor,
                      );
                    }
                    for (const [raw, color] of [[pos.takeProfit, bullColor], [pos.stopLoss, bearColor]] as const) {
                      if (!raw || Number(raw) <= 0) continue;
                      const py = yFor(Number(raw));
                      if (py < PAD_TOP || py > PAD_TOP + plotH) continue;
                      drawAxisTag(py, formatFixed(raw, d), color, "#FFFFFF");
                    }
                  }

                  // Live price right-axis tag
                  if (Number.isFinite(livePrice) && liveY >= PAD_TOP && liveY <= PAD_TOP + plotH) {
                    const latestRow = rows[rows.length - 1];
                    const liveBull = !latestRow || Number(latestRow[4]) >= Number(latestRow[1]);
                    drawAxisTag(liveY, livePrice.toFixed(d), liveBull ? bullColor : bearColor, "#FFFFFF");
                  }

                  // Crosshair or quick-order right-axis tag (topmost)
                  if (preview) {
                    drawAxisTag(preview.y, preview.price, preview.kind === "tp" ? bullColor : bearColor, "#FFFFFF");
                  } else if (qo && qo.orderType === "limit" && Number.isFinite(Number(qo.price))) {
                    const qy = yFor(Number(qo.price));
                    if (qy >= PAD_TOP && qy <= PAD_TOP + plotH) {
                      drawAxisTag(qy, qo.price, accentBlue, "#FFFFFF");
                    }
                  } else if (hp && hp.y >= PAD_TOP && hp.y <= PAD_TOP + plotH) {
                    const hoveredPrice = props.snapPrice(priceForY(hp.y, scale));
                    drawAxisTag(hp.y, hoveredPrice, isDark ? "#334155" : "#1E293B", "#FFFFFF");
                  }
                }}
              />
            </If>
          }
        >
          {(err) => (
            <View class="flex-1 items-center justify-center p-4 gap-2">
              <Text class="text-xs font-medium text-rose-500">{translate("chart.failed", { error: err() })}</Text>
              <View
                role="button"
                tooltip={translate("chart.retry")}
                accessibilityLabel={translate("chart.retry")}
                onPress={props.onRetry}
                class="flex-row items-center gap-1.5 px-2.5 py-1 rounded bg-secondary hover:bg-secondary/80 cursor-pointer"
              >
                <LucideIcon name="refresh-cw" size={12} tone="foreground" />
                <Text class="text-xs font-medium text-foreground">{translate("common.retry")}</Text>
              </View>
            </View>
          )}
        </If>

        {/* Floating History Loading / Error Pill (zero layout shift) */}
        <If when={props.paging() || !!props.pageError() || (!!props.error() && props.candles().length > 0) || (props.exhausted() && windowInfo().firstIndex <= 1)}>
          <View
            testID="chart-history-status"
            role={props.pageError() || props.error() ? "button" : undefined}
            onPress={() => {
              if (props.pageError()) props.onOlder();
              else if (props.error()) props.onRetry();
            }}
            class="absolute top-2.5 right-[86px] flex-row items-center gap-1.5 px-2.5 py-0.5 rounded-full border bg-card/95"
            classList={{
              "border-rose-500/45 cursor-pointer": !!props.pageError() || !!props.error(),
              "border-border/80": !props.pageError() && !props.error(),
            }}
          >
            <Text
              class="text-[10px] font-medium"
              classList={{
                "text-rose-500": !!props.pageError() || !!props.error(),
                "text-muted-foreground": !props.pageError() && !props.error(),
              }}
            >
              {props.pageError() || props.error()
                ? (props.pageError() ?? props.error()) + translate("chart.tapRetry")
                : props.paging()
                  ? translate("chart.loadingHistory")
                  : translate("chart.oldest")}
            </Text>
          </View>
        </If>

        {/* Interactive Position & TP/SL Overlay Pills */}
        <Each of={overlayPills()} key={(item) => item.id}>
          {(item) => {
            const isPos = () => item().kind === "position";
            const isTp = () => item().kind === "tp";
            const pos = () => item().position;
            const isBuy = () => pos().side === "buy";
            const pnlPositive = () => Number(pos().unrealizedPnl) >= 0;

            return (
              <If
                when={isPos()}
                else={
                  <View
                    testID={`chart-${item().kind}-${pos().positionId}`}
                    accessibilityLabel={translate("chart.protectionLine", { kind: translate(isTp() ? "protection.tp" : "protection.sl"), price: item().priceText })}
                    tooltip={isTp() ? translate("chart.tpDrag") : translate("chart.slDrag")}
                    onTouchStart={(e) => {
                      e.stopPropagation();
                      beginProtectGesture(pos(), item().price, e.pageX, e.pageY, isTp() ? "tp" : "sl");
                    }}
                    onTouchMove={(e) => {
                      e.stopPropagation();
                      moveGesture(e.pageX, e.pageY);
                    }}
                    onTouchEnd={(e) => {
                      e.stopPropagation();
                      endGesture(e.pageX, e.pageY);
                    }}
                    onTouchCancel={cancelGesture}
                    class="absolute left-2.5 h-[21px] flex-row items-center rounded border bg-card/95 overflow-hidden cursor-ns-resize"
                    classList={{
                      "border-emerald-500/60": isTp(),
                      "border-rose-500/60": !isTp(),
                    }}
                    style={{ top: item().top, boxShadow: "0 2px 8px rgba(0,0,0,0.18)" }}
                  >
                    <View
                      class="h-full px-1.5 items-center justify-center"
                      classList={{
                        "bg-emerald-600": isTp(),
                        "bg-rose-600": !isTp(),
                      }}
                    >
                      <Text class="text-[10px] font-bold text-white">{isTp() ? "TP" : "SL"}</Text>
                    </View>
                    <View class="flex-row items-center gap-1.5 px-1.5">
                      <Text
                        class="text-[10px] font-semibold text-foreground"
                        style={{ fontVariant: ["tabular-nums"] }}
                      >
                        {item().priceText}
                      </Text>
                      <If when={item().estPnl !== null}>
                        <Text
                          class="text-[10px] font-medium"
                          style={{ fontVariant: ["tabular-nums"] }}
                          classList={{
                            "text-emerald-500": (item().estPnl ?? 0) >= 0,
                            "text-rose-500": (item().estPnl ?? 0) < 0,
                          }}
                        >
                          {formatSignedMoney(String(item().estPnl))}
                        </Text>
                      </If>
                      <Text class="text-[9px] text-muted-foreground">↕</Text>
                    </View>
                  </View>
                }
              >
                <View
                  testID={`chart-position-${pos().positionId}`}
                  class="absolute left-2.5 h-[24px] flex-row items-center rounded-md border bg-card/95 overflow-hidden"
                  classList={{
                    "border-emerald-500/50": isBuy(),
                    "border-rose-500/50": !isBuy(),
                  }}
                  style={{ top: item().top, boxShadow: "0 3px 10px rgba(0,0,0,0.22)" }}
                >
                  {/* Draggable Position Body (Side + Qty + PnL + TP/SL Grip) */}
                  <View
                    testID={`chart-position-drag-${pos().positionId}`}
                    accessibilityLabel={translate("chart.positionDrag", { positionId: pos().positionId, side: translate(isBuy() ? "position.long" : "position.short"), qty: pos().qty })}
                    tooltip={translate("chart.protectionDrag")}
                    onTouchStart={(e) => {
                      e.stopPropagation();
                      beginProtectGesture(pos(), item().price, e.pageX, e.pageY, undefined);
                    }}
                    onTouchMove={(e) => {
                      e.stopPropagation();
                      moveGesture(e.pageX, e.pageY);
                    }}
                    onTouchEnd={(e) => {
                      e.stopPropagation();
                      endGesture(e.pageX, e.pageY);
                    }}
                    onTouchCancel={cancelGesture}
                    class="h-full flex-row items-center cursor-ns-resize"
                  >
                    <View
                      class="h-full px-1.5 items-center justify-center"
                      classList={{
                        "bg-emerald-600": isBuy(),
                        "bg-rose-600": !isBuy(),
                      }}
                    >
                      <Text class="text-[10px] font-bold text-white" style={{ fontVariant: ["tabular-nums"] }}>
                        {isBuy() ? translate("position.long") : translate("position.short")} {pos().qty}
                      </Text>
                    </View>

                    <View class="flex-row items-center gap-1.5 px-2">
                      <Text
                        class="text-[11px] font-bold"
                        style={{ fontVariant: ["tabular-nums"] }}
                        classList={{
                          "text-emerald-500": pnlPositive(),
                          "text-rose-500": !pnlPositive(),
                        }}
                      >
                        {formatSignedMoney(pos().unrealizedPnl)} USD
                      </Text>
                    </View>

                    <View class="w-px h-3.5 bg-border/80" />

                    <View
                      testID={`chart-position-tpsl-${pos().positionId}`}
                      class="h-full px-1.5 flex-row items-center gap-0.5 bg-secondary/50 hover:bg-secondary/90"
                    >
                      <Text class="text-[10px] font-semibold text-muted-foreground">TP/SL</Text>
                      <Text class="text-[9px] text-muted-foreground">↕</Text>
                    </View>
                  </View>

                  <View class="w-px h-3.5 bg-border/80" />

                  {/* Close Position Button on Position Line */}
                  <View
                    testID={`chart-position-close-${pos().positionId}`}
                    role="button"
                    tooltip={translate("close.market")}
                    accessibilityLabel={translate("position.closeById", { positionId: pos().positionId })}
                    onTouchStart={(e) => e.stopPropagation()}
                    onPress={() => props.onClosePosition(pos())}
                    class="w-[24px] h-full items-center justify-center hover:bg-rose-500/20 cursor-pointer transition-colors"
                  >
                    <LucideIcon name="x" size={11} tone="muted" />
                  </View>
                </View>
              </If>
            );
          }}
        </Each>

        {/* Live TP/SL Drag Preview Floating Banner */}
        <If when={dragPreview()}>
          {(preview) => {
            const isTp = () => preview().kind === "tp";
            const est = () => estimatePnl(preview().position, Number(preview().price), contractSize());
            const top = () => Math.max(PAD_TOP + 2, Math.min(PAD_TOP + plotHeight() - 26, preview().y - 12));
            return (
              <View
                testID="chart-protection-preview"
                class="absolute left-2.5 h-[24px] flex-row items-center gap-1.5 px-2 rounded-md border"
                classList={{
                  "bg-emerald-600 border-emerald-400": isTp(),
                  "bg-rose-600 border-rose-400": !isTp(),
                }}
                style={{ top: top(), boxShadow: "0 4px 12px rgba(0,0,0,0.3)" }}
              >
                <Text class="text-[10px] font-bold text-white" style={{ fontVariant: ["tabular-nums"] }}>
                  {translate(preview().isAdjust ? "chart.adjustProtection" : "chart.setProtection", { kind: translate(isTp() ? "protection.tp" : "protection.sl"), price: preview().price })}
                </Text>
                <If when={est() !== null}>
                  <Text class="text-[10px] font-semibold text-white/90" style={{ fontVariant: ["tabular-nums"] }}>
                    ({formatSignedMoney(String(est()))} USD)
                  </Text>
                </If>
                <Text class="text-[10px] text-white/80">{translate("chart.releaseConfirm")}</Text>
              </View>
            );
          }}
        </If>

        {/* Right-Axis `+` Trigger & Quick-Order Popover (Default Limit) */}
        <If when={dragPreview() ? null : activeAxisTarget()}>
          {(target) => (
            <Popover
              open={quickOrder() !== null}
              onOpenChange={(e) => {
                if (e.open) {
                  quickOrder.set({
                    y: target().y,
                    price: target().price,
                    orderType: "limit",
                  });
                } else {
                  quickOrder.set(null);
                }
              }}
              placement="left"
              align="center"
              offset={8}
              margin={10}
              closeOnEscape
              closeOnPressOutside
              class="absolute"
              style={{
                left: Math.max(PAD_LEFT, chartWidth() - PAD_RIGHT - 22),
                top: target().y - 10,
              }}
              popupClass="w-[244px] rounded-xl border border-border bg-card p-3 gap-2.5"
              popupStyle={{ boxShadow: "0 14px 36px rgba(0, 0, 0, 0.36)" }}
              trigger={
                <View
                  testID="chart-axis-plus"
                  role="button"
                  tooltip={translate("chart.quickOrderTip", { price: target().price })}
                  accessibilityLabel={translate("chart.quickOrderAt", { price: target().price })}
                  onMouseEnter={() => axisHover.set(true)}
                  onMouseLeave={() => axisHover.set(false)}
                  onTouchStart={(e) => e.stopPropagation()}
                  class="w-5 h-5 rounded items-center justify-center bg-blue-600 hover:bg-blue-500 cursor-pointer transition-opacity"
                  classList={{
                    "opacity-100": target().hovered || quickOrder() !== null,
                    "opacity-75": !target().hovered && quickOrder() === null,
                  }}
                  style={{ boxShadow: "0 2px 6px rgba(0,0,0,0.28)" }}
                >
                  <LucideIcon name="plus" size={12} tone="white" strokeWidth={2.5} />
                </View>
              }
            >
              <If when={quickOrder()}>
                {(qo) => (
                  <View testID="chart-quick-order-popover" class="gap-2.5">
                    <View class="flex-row items-center justify-between gap-2">
                      <Text class="text-xs font-bold text-foreground">{translate("chart.quickOrderTitle", { symbol: props.symbol() })}</Text>
                      <View class="flex-row items-center gap-1">
                        <View class="flex-row rounded bg-secondary/80 p-0.5 gap-0.5">
                          {(["limit", "market"] as const).map((t) => {
                            const selected = () => qo().orderType === t;
                            return (
                              <View
                                testID={`quick-order-type-${t}`}
                                role="button"
                                accessibilityState={{ selected: selected() }}
                                onPress={() => quickOrder.update((prev) => (prev ? { ...prev, orderType: t } : prev))}
                                class="px-1.5 py-0.5 rounded-[4px] cursor-pointer"
                                classList={{ "bg-background": selected() }}
                              >
                                <Text
                                  class="text-[10px] font-semibold"
                                  classList={{
                                    "text-foreground": selected(),
                                    "text-muted-foreground": !selected(),
                                  }}
                                >
                                  {t === "limit" ? translate("order.limitPriceType") : translate("order.marketPrice")}
                                </Text>
                              </View>
                            );
                          })}
                        </View>
                        <View
                          testID="quick-order-close"
                          role="button"
                          accessibilityLabel={translate("chart.quickClose")}
                          onPress={() => quickOrder.set(null)}
                          class="w-5 h-5 rounded items-center justify-center hover:bg-secondary cursor-pointer"
                        >
                          <LucideIcon name="x" size={11} tone="muted" />
                        </View>
                      </View>
                    </View>

                    <If when={qo().orderType === "limit"}>
                      <View class="gap-1">
                        <Text class="text-[10px] text-muted-foreground">{translate("chart.limitPrice")}</Text>
                        <Input
                          testID="quick-order-price"
                          accessibilityLabel={translate("chart.quickPrice")}
                          value={qo().price}
                          keyboardType="decimal-pad"
                          onChange={(e) => quickOrder.update((prev) => (prev ? { ...prev, price: e.value } : prev))}
                          class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                          style={{ fontVariant: ["tabular-nums"] }}
                        />
                      </View>
                    </If>

                    <View class="gap-1">
                      <Text class="text-[10px] text-muted-foreground">{translate("order.lots")}</Text>
                      <View class="flex-row items-center gap-1.5">
                        <Input
                          testID="quick-order-qty"
                          accessibilityLabel={translate("chart.quickQty")}
                          value={props.qty()}
                          keyboardType="decimal-pad"
                          onChange={(e) => props.setQty(e.value)}
                          class="flex-1 h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                          style={{ fontVariant: ["tabular-nums"] }}
                        />
                        <Text class="text-[11px] text-muted-foreground">{translate("unit.lots")}</Text>
                      </View>
                    </View>

                    <View class="flex-row gap-1.5 pt-0.5">
                      <View
                        testID="quick-order-buy"
                        role="button"
                        accessibilityLabel={translate("chart.quickBuy")}
                        onPress={() => submitQuickOrder("buy")}
                        class="flex-1 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 items-center justify-center cursor-pointer transition-colors"
                      >
                        <Text class="text-xs font-semibold text-white">
                          {qo().orderType === "limit" ? translate("chart.limitBuy") : translate("order.marketBuy")}
                        </Text>
                      </View>
                      <View
                        testID="quick-order-sell"
                        role="button"
                        accessibilityLabel={translate("chart.quickSell")}
                        onPress={() => submitQuickOrder("sell")}
                        class="flex-1 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 items-center justify-center cursor-pointer transition-colors"
                      >
                        <Text class="text-xs font-semibold text-white">
                          {qo().orderType === "limit" ? translate("chart.limitSell") : translate("order.marketSell")}
                        </Text>
                      </View>
                    </View>
                  </View>
                )}
              </If>
            </Popover>
          )}
        </If>
      </View>
    </View>
  );
}
