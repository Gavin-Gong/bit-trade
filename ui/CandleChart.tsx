import { Canvas, colorScheme, signal, Text, View } from "nsh";
import type { Candle, Instrument, Interval, Ticker } from "../cfd/model";
import { formatFixed, formatShortDateTime } from "./format";
import { LucideIcon } from "./Icons";

export interface CandleChartProps {
  symbol: () => string;
  instrument: () => Pick<Instrument, "digits"> | undefined;
  ticker: () => Ticker | undefined;
  candles: () => Candle[];
  interval: () => Interval;
  loading: () => boolean;
  error: () => string | null;
  onIntervalChange: (interval: Interval) => void;
  onRetry: () => void;
}

const INTERVALS: Interval[] = ["1m", "15m", "1h", "4h", "1d"];

export function CandleChart(props: CandleChartProps) {
  const hoveredIndex = signal<number | null>(null);
  const hoverPos = signal<{ x: number; y: number } | null>(null);
  const chartWidth = signal(0);

  const digits = () => Number(props.instrument()?.digits ?? "2");
  const activeCandle = () => {
    const list = props.candles();
    if (!list.length) return null;
    const idx = hoveredIndex();
    if (idx !== null && idx >= 0 && idx < list.length) return list[idx];
    return list[list.length - 1];
  };

  function handlePointer(x: number, y: number) {
    const list = props.candles();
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
                accessibilityLabel={`K线周期 ${iv}`}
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

        <View class="flex-row items-center gap-2.5">
          <If
            when={activeCandle()}
            else={<Text class="text-[11px] text-muted-foreground">等待 K 线...</Text>}
          >
            {(c) => {
              const up = () => Number(c()[4]) >= Number(c()[1]);
              return (
                <View class="flex-row items-center flex-wrap gap-2">
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {formatShortDateTime(c()[0])}
                  </Text>
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    开 <Text class="text-foreground font-medium">{formatFixed(c()[1], digits())}</Text>
                  </Text>
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    高 <Text class="text-emerald-500 font-medium">{formatFixed(c()[2], digits())}</Text>
                  </Text>
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    低 <Text class="text-rose-500 font-medium">{formatFixed(c()[3], digits())}</Text>
                  </Text>
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    收{" "}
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
            {props.loading() ? "刷新中" : `${props.candles().length}根`}
          </Text>
        </View>
      </View>

      {/* Main Chart Surface */}
      <View class="flex-1 min-h-[260px] relative">
        <If
          when={props.error()}
          else={
            <If
              when={props.candles().length > 0}
              else={
                <View class="flex-1 items-center justify-center p-4 gap-1.5">
                  <Text class="text-xs text-muted-foreground">
                    {props.loading() ? "正在加载 K 线..." : "暂无 K 线数据"}
                  </Text>
                </View>
              }
            >
              <Canvas
                testID="kline-canvas"
                class="flex-1 w-full h-full cursor-crosshair"
                onLayout={(e) => chartWidth.set(e.bounds.size.width)}
                onMouseMove={(e) => handlePointer(e.position.x, e.position.y)}
                onMouseLeave={() => {
                  hoveredIndex.set(null);
                  hoverPos.set(null);
                }}
                draw={(cx, size) => {
                  const list = props.candles();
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

                  let minP = Infinity;
                  let maxP = -Infinity;
                  for (const row of list) {
                    const hi = Number(row[2]);
                    const lo = Number(row[3]);
                    if (hi > maxP) maxP = hi;
                    if (lo < minP) minP = lo;
                  }
                  const ticker = props.ticker();
                  const livePrice = ticker ? Number(ticker.ask1) : NaN;
                  if (Number.isFinite(livePrice)) {
                    if (livePrice > maxP) maxP = livePrice;
                    if (livePrice < minP) minP = livePrice;
                  }
                  if (!Number.isFinite(minP) || !Number.isFinite(maxP)) return;
                  const range = maxP - minP || Math.max(Math.abs(maxP) * 0.002, 0.01);
                  const pMin = minP - range * 0.08;
                  const pMax = maxP + range * 0.08;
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
              <Text class="text-xs font-medium text-rose-500">K 线加载失败：{err()}</Text>
              <View
                role="button"
                tooltip="重试加载 K 线"
                accessibilityLabel="重试加载 K 线"
                onPress={props.onRetry}
                class="flex-row items-center gap-1.5 px-2.5 py-1 rounded bg-secondary hover:bg-secondary/80 cursor-pointer"
              >
                <LucideIcon name="refresh-cw" size={12} tone="foreground" />
                <Text class="text-xs font-medium text-foreground">重试</Text>
              </View>
            </View>
          )}
        </If>
      </View>
    </View>
  );
}
