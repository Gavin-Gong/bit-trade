import { t as translate } from "nsh/i18n";
import { Canvas, colorScheme, effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { moveViewport, visibleRange } from "./chartHistory";
import type { Viewport } from "./chartHistory";
import type { Candle, Instrument, Interval, Position, Side, Ticker } from "../cfd/model";
import { formatFixed, formatShortDateTime } from "./format";
import { LucideIcon } from "./Icons";

export interface CandleChartProps {
  symbol: () => string;
  instrument: () => Pick<Instrument, "digits"> | undefined;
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
  snapPrice: (value: number) => string;
  loading: () => boolean;
  error: () => string | null;
  onIntervalChange: (interval: Interval) => void;
  onRetry: () => void;
}

const INTERVALS: Interval[] = ["1m", "5m", "15m", "30m", "1h", "4h", "1d"];

export function CandleChart(props: CandleChartProps) {
  const hoveredIndex = signal<number | null>(null);
  const hoverPos = signal<{ x: number; y: number } | null>(null);
  const chartWidth = signal(0);

  const height = signal(0), selectedPrice = signal<string | undefined>(undefined);
  const plotWidth = () => Math.max(1, chartWidth() - 80);
  let drag: { x: number; y: number; first: Viewport; moved: boolean } | undefined;
  effect(() => {
    props.symbol(); props.interval();
    drag = undefined;
    selectedPrice.set(undefined); hoveredIndex.set(null); hoverPos.set(null);
  });
  const visible = () => {
    const rows = props.candles(), { start, count } = visibleRange(rows, props.viewport());
    return rows.slice(start, start + count);
  };
  function prices(list: Candle[]) {
    const values = list.flatMap(row => [Number(row[2]), Number(row[3])]);
    for (const p of props.positions()) values.push(Number(p.openPrice));
    if (props.ticker()) values.push(Number(props.ticker()!.ask1));
    const low = Math.min(...values), high = Math.max(...values);
    const pad = (high - low || Math.max(high * 0.002, 0.01)) * 0.10;
    return { pMin: low - pad, pMax: high + pad };
  }
  function priceAt(y: number) {
    const { pMin, pMax } = prices(visible());
    return pMax - (pMax - pMin) * (y - 12) / Math.max(1, height() - 34);
  }
  function positionLabels() {
    const list = visible();
    if (!list.length || height() < 60) return [];
    const { pMin, pMax } = prices(list);
    const labels = props.positions().map(position => ({ position, y: 12 + (pMax - Number(position.openPrice)) / (pMax - pMin) * (height() - 34), top: 0 }));
    labels.sort((a, b) => a.y - b.y);
    let bottom = 0;
    for (const label of labels) { label.top = Math.max(bottom, label.y - 18); bottom = label.top + 19; }
    return labels;
  }
  function updateViewport(v: Viewport, movingBack: boolean) {
    props.setViewport(v);
    if (movingBack && visibleRange(props.candles(), v).start < 3 && !props.pageError()) props.onOlder();
  }
  function begin(x: number, y: number) {
    if (x < 8 || x > chartWidth() - 72 || y < 12 || y > height() - 22) return;
    const v = props.viewport(), rows = props.candles();
    drag = { x, y, moved: false, first: { ...v, first: rows[visibleRange(rows, v).start]?.[0] ?? null } };
  }
  function move(x: number, y: number) {
    if (!drag || (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 4)) return;
    drag.moved = true;
    const shift = (drag.x - x) * visibleRange(props.candles(), drag.first).count / plotWidth();
    updateViewport(moveViewport(props.candles(), drag.first, shift), shift < 0);
  }
  const digits = () => Number(props.instrument()?.digits ?? "2");
  const activeCandle = () => {
    const list = visible();
    if (!list.length) return null;
    const idx = hoveredIndex();
    if (idx !== null && idx >= 0 && idx < list.length) return list[idx];
    return list[list.length - 1];
  };

  function handlePointer(x: number, y: number) {
    const list = visible();
    const w = chartWidth();
    if (!list.length || w <= 80) {
      hoveredIndex.set(null);
      hoverPos.set(null);
      return;
    }
    const padLeft = 8;
    const padRight = 72;
    const plotW = Math.max(1, w - padLeft - padRight);
    const relX = Math.max(0, Math.min(plotW - 1, x - padLeft));
    const idx = Math.max(0, Math.min(list.length - 1, Math.floor((relX / plotW) * list.length)));
    hoveredIndex.set(idx);
    hoverPos.set({ x, y });
  }

  return (
    <View class="flex-1 min-h-0 bg-background">
      {/* Compact Chart Toolbar: Intervals + OHLC Inline */}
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

        <View class="flex-row items-center gap-2">
          <Input testID="chart-qty" accessibilityLabel={translate("chart.orderQty")} value={props.qty()} keyboardType="decimal-pad" onChange={e => props.setQty(e.value)} class="w-[48px] h-6 rounded border border-input px-1 text-xs text-foreground" />
          <Text class="text-[11px] text-muted-foreground">{translate("unit.lots")}</Text>
          {(["buy", "sell"] as const).map(side => (
            <View testID={"chart-" + side} role="button" onPress={() => props.onTrade(side, selectedPrice())} class="rounded bg-secondary px-2 py-1 cursor-pointer">
              <Text class={side === "buy" ? "text-xs text-emerald-500" : "text-xs text-rose-500"}>
                {selectedPrice()
                  ? translate(side === "buy" ? "chart.buyAt" : "chart.sellAt", { price: selectedPrice() })
                  : translate(side === "buy" ? "order.marketBuy" : "order.marketSell")}
              </Text>
            </View>
          ))}
          <If when={selectedPrice()}><View role="button" accessibilityLabel={translate("chart.clearPrice")} onPress={() => selectedPrice.set(undefined)}><Text class="text-xs text-muted-foreground">×</Text></View></If>
          <View testID="chart-fullscreen" role="button" onPress={() => props.onFullscreen(!props.fullscreen())} class="rounded bg-secondary px-2 py-1 cursor-pointer">
            <Text class="text-xs text-foreground">{props.fullscreen() ? translate("chart.exitFullscreen") : translate("chart.fullscreen")}</Text>
          </View>
        </View>
        <View class="flex-row items-center gap-2.5">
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
            {props.loading() ? translate("common.refreshing") : translate("chart.barCount", { visible: visible().length, total: props.candles().length })}
          </Text>
        </View>
      </View>

      <If when={props.paging() || props.exhausted() || !!props.pageError() || (!!props.error() && props.candles().length > 0)}>
        <View class="px-3 py-1" role="button" onPress={() => props.pageError() ? props.onOlder() : props.error() && props.onRetry()}>
          <Text class="text-[11px] text-muted-foreground">{props.pageError() || props.error() ? (props.pageError() ?? props.error()) + translate("chart.tapRetry") : props.paging() ? translate("chart.loadingHistory") : translate("chart.oldest")}</Text>
        </View>
      </If>
      {/* Main Chart Surface */}
      <View class="flex-1 min-h-[260px] relative">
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
                onLayout={(e) => { chartWidth.set(e.bounds.size.width); height.set(e.bounds.size.height); }}
                role="button" accessibilityLabel={translate("chart.accessibility")}
                onPress={e => {
                  const { x, y } = e.position;
                  if (x >= 8 && x <= chartWidth() - 72 && y >= 12 && y <= height() - 22) selectedPrice.set(props.snapPrice(priceAt(y)));
                }}
                onTouchStart={e => begin(e.locationX, e.locationY)}
                onTouchMove={e => move(e.locationX, e.locationY)}
                onTouchEnd={e => { move(e.locationX, e.locationY); drag = undefined; }}
                onTouchCancel={() => { drag = undefined; }}
                onWheel={e => {
                  const delta = e.delta.y * (e.deltaMode === "lines" ? 22 : 1);
                  if (!delta || drag) return;
                  const scale = Math.exp(Math.max(-1, Math.min(1, delta / 180)));
                  updateViewport(moveViewport(props.candles(), props.viewport(), 0, scale, (e.position.x - 8) / plotWidth()), delta > 0);
                }}
                onMouseMove={(e) => handlePointer(e.position.x, e.position.y)}
                onMouseLeave={() => {
                  hoveredIndex.set(null);
                  hoverPos.set(null);
                }}
                draw={(cx, size) => {
                  const list = visible();
                  const isDark = colorScheme() === "dark";
                  const d = digits();
                  const w = size.width;
                  const h = size.height;
                  cx.clearRect(0, 0, w, h);
                  if (!list.length || w < 60 || h < 60) return;

                  const padLeft = 8;
                  const padRight = 72;
                  const padTop = 12;
                  const padBottom = 22;
                  const plotW = Math.max(1, w - padLeft - padRight);
                  const plotH = Math.max(1, h - padTop - padBottom);

                  const { pMin, pMax } = prices(list);
                  const livePrice = Number(props.ticker()?.ask1);
                  const yFor = (price: number) => padTop + ((pMax - price) / (pMax - pMin)) * plotH;

                  const gridColor = isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.07)";
                  const axisColor = isDark ? "#94A3B8" : "#64748B";
                  const bullColor = "#10B981";
                  const bearColor = "#EF4444";

                  // Horizontal gridlines & right price axis
                  const liveY = Number.isFinite(livePrice) ? yFor(livePrice) : NaN;
                  cx.font = "500 10px -apple-system, BlinkMacSystemFont, sans-serif";
                  cx.fontVariantNumeric = "tabular-nums";
                  cx.textAlign = "left";
                  cx.textBaseline = "middle";
                  const rows = 4;
                  for (let i = 0; i <= rows; i++) {
                    const y = padTop + (plotH * i) / rows;
                    const priceVal = pMax - ((pMax - pMin) * i) / rows;
                    cx.beginPath();
                    cx.strokeStyle = gridColor;
                    cx.lineWidth = 1;
                    cx.moveTo(padLeft, Math.round(y) + 0.5);
                    cx.lineTo(w - padRight, Math.round(y) + 0.5);
                    cx.stroke();

                    if (!Number.isFinite(liveY) || Math.abs(y - liveY) > 14) {
                      cx.fillStyle = axisColor;
                      cx.fillText(priceVal.toFixed(d), w - padRight + 6, y);
                    }
                  }

                  // Subtle vertical gridlines & time labels
                  const stepX = plotW / list.length;
                  const labelStep = Math.max(1, Math.floor(list.length / 5));
                  const firstLabel = Math.min(list.length - 1, Math.floor(labelStep / 2));
                  cx.textAlign = "center";
                  cx.textBaseline = "top";
                  for (let i = firstLabel; i < list.length; i += labelStep) {
                    const x = padLeft + (i + 0.5) * stepX;
                    cx.beginPath();
                    cx.strokeStyle = gridColor;
                    cx.lineWidth = 1;
                    cx.moveTo(Math.round(x) + 0.5, padTop);
                    cx.lineTo(Math.round(x) + 0.5, padTop + plotH);
                    cx.stroke();

                    cx.fillStyle = axisColor;
                    cx.fillText(formatShortDateTime(list[i][0]).slice(6), x, padTop + plotH + 5);
                  }

                  // Right axis separator line
                  cx.beginPath();
                  cx.strokeStyle = gridColor;
                  cx.lineWidth = 1;
                  cx.moveTo(w - padRight + 0.5, padTop);
                  cx.lineTo(w - padRight + 0.5, padTop + plotH);
                  cx.stroke();

                  // Candlesticks
                  const bodyW = Math.max(2, Math.min(10, stepX * 0.64));
                  const hIdx = hoveredIndex();
                  for (let i = 0; i < list.length; i++) {
                    const row = list[i];
                    const o = Number(row[1]);
                    const hi = Number(row[2]);
                    const lo = Number(row[3]);
                    const cl = Number(row[4]);
                    const bull = cl >= o;
                    const color = bull ? bullColor : bearColor;
                    const xCenter = padLeft + (i + 0.5) * stepX;
                    const yHigh = yFor(hi);
                    const yLow = yFor(lo);
                    const yOpen = yFor(o);
                    const yClose = yFor(cl);
                    const top = Math.min(yOpen, yClose);
                    const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));

                    if (hIdx === i) {
                      cx.fillStyle = isDark ? "rgba(255,255,255,0.05)" : "rgba(15,23,42,0.05)";
                      cx.fillRect(xCenter - stepX / 2, padTop, stepX, plotH);
                    }

                    cx.beginPath();
                    cx.strokeStyle = color;
                    cx.lineWidth = 1.2;
                    cx.moveTo(xCenter, yHigh);
                    cx.lineTo(xCenter, yLow);
                    cx.stroke();

                    cx.fillStyle = color;
                    cx.fillRect(xCenter - bodyW / 2, top, bodyW, bodyH);
                  }

                  // Live dashed reference line + right price tag
                  if (Number.isFinite(livePrice)) {
                    const ly = yFor(livePrice);
                    cx.save();
                    cx.beginPath();
                    cx.setLineDash([4, 3]);
                    cx.strokeStyle = bullColor;
                    cx.lineWidth = 1;
                    cx.moveTo(padLeft, ly);
                    cx.lineTo(w - padRight, ly);
                    cx.stroke();
                    cx.restore();

                    const tagW = padRight - 6;
                    const tagH = 16;
                    cx.fillStyle = bullColor;
                    cx.beginPath();
                    cx.roundRect(w - padRight + 3, ly - tagH / 2, tagW, tagH, 3);
                    cx.fill();

                    cx.fillStyle = "#FFFFFF";
                    cx.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
                    cx.textAlign = "left";
                    cx.textBaseline = "middle";
                    cx.fillText(livePrice.toFixed(d), w - padRight + 7, ly + 0.5);
                  }

                  cx.textAlign = "left";
                  cx.textBaseline = "bottom";
                  for (const p of props.positions()) {
                    const y = yFor(Number(p.openPrice));
                    cx.strokeStyle = cx.fillStyle = Number(p.unrealizedPnl) >= 0 ? bullColor : bearColor;
                    cx.beginPath(); cx.moveTo(padLeft, y); cx.lineTo(w - padRight, y); cx.stroke();

                    for (const [label, price] of [["TP", p.takeProfit], ["SL", p.stopLoss]] as const) {
                      if (!price || Number(price) < pMin || Number(price) > pMax) continue;
                      const py = yFor(Number(price));
                      cx.save(); cx.setLineDash([2, 3]); cx.beginPath(); cx.moveTo(padLeft, py); cx.lineTo(w - padRight, py); cx.stroke(); cx.restore();
                      cx.fillText(label + " " + price, padLeft + 3, py - 2);
                    }
                  }
                  // Crosshair guide lines
                  const hp = hoverPos();
                  if (hp && hIdx !== null && hp.y >= padTop && hp.y <= padTop + plotH) {
                    const xCenter = padLeft + (hIdx + 0.5) * stepX;
                    cx.save();
                    cx.setLineDash([2, 3]);
                    cx.strokeStyle = isDark ? "rgba(226,232,240,0.35)" : "rgba(15,23,42,0.3)";
                    cx.lineWidth = 1;
                    cx.beginPath();
                    cx.moveTo(xCenter, padTop);
                    cx.lineTo(xCenter, padTop + plotH);
                    cx.moveTo(padLeft, hp.y);
                    cx.lineTo(w - padRight, hp.y);
                    cx.stroke();
                    cx.restore();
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
        <Each of={positionLabels()} key={l => l.position.positionId}>
          {label => <View testID={"chart-position-" + label().position.positionId}
              class="absolute left-2 h-[18px] px-1 rounded bg-card border border-border justify-center"
              style={{ top: label().top }}>
              <Text class="text-[10px] font-semibold" classList={{ "text-emerald-500": Number(label().position.unrealizedPnl) >= 0, "text-rose-500": Number(label().position.unrealizedPnl) < 0 }}>
                {label().position.positionId} · {label().position.side === "buy" ? translate("position.long") : translate("position.short")} {label().position.qty} · {label().position.unrealizedPnl} USD
              </Text>
            </View>}
        </Each>
      </View>
    </View>
  );
}
