import { t as translate } from "nsh/i18n";
import { batch, signal } from "nsh";
import type { Candle, Interval } from "../cfd/model";

export function candleHistory(read: (symbol: string, interval: Interval, end?: number) => Promise<Candle[]>) {
  const rows = signal<Candle[]>([]);
  const loading = signal(false), paging = signal(false), exhausted = signal(false);
  const error = signal<string | null>(null), pageError = signal<string | null>(null);
  let generation = 0, symbol = "", interval: Interval = "15m";

  function select(nextSymbol: string, nextInterval: Interval) {
    if (symbol === nextSymbol && interval === nextInterval) return;
    generation++;
    symbol = nextSymbol;
    interval = nextInterval;
    batch(() => {
      rows.set([]);
      loading.set(false);
      paging.set(false);
      exhausted.set(false);
      error.set(null);
      pageError.set(null);
    });
  }
  async function fetchPage(older = false) {
    const busy = older ? paging : loading, problem = older ? pageError : error;
    if (!symbol || busy() || (older && (!rows().length || exhausted()))) return;
    const version = generation, before = older ? Number(rows()[0][0]) : undefined;
    busy.set(true);
    problem.set(null);
    try {
      const page = await read(symbol, interval, before === undefined ? undefined : before - 1);
      if (version !== generation) return;
      const incoming = page.filter(row => before === undefined || Number(row[0]) < before);
      const merged = new Map(rows().map(row => [Number(row[0]), row]));
      for (const row of incoming) merged.set(Number(row[0]), row);
      rows.set([...merged.values()].sort((a, b) => Number(a[0]) - Number(b[0])));
      if (older && !incoming.length) exhausted.set(true);
    } catch (e) {
      if (version === generation) problem.set(e instanceof Error ? e.message : translate("chart.readFailed"));
    } finally {
      if (version === generation) busy.set(false);
    }
  }
  return { rows, loading, paging, exhausted, error, pageError, select, fetchPage };
}

export interface Viewport { first: string | null; offset?: number; count: number }
export const initialViewport: Viewport = { first: null, count: 55 };

export interface ViewportWindow {
  viewStart: number;
  viewCount: number;
  firstIndex: number;
  lastIndex: number;
  visibleCount: number;
  rightBlank: number;
}

export function viewportWindow(rows: Candle[], viewport: Viewport): ViewportWindow {
  const viewCount = Math.max(1, viewport.count);
  if (!rows.length) {
    return { viewStart: 0, viewCount, firstIndex: 0, lastIndex: -1, visibleCount: 0, rightBlank: 0 };
  }
  const maxRightBlank = Math.max(8, viewCount * 0.72);
  const minStart = Math.min(0, rows.length - viewCount);
  const maxStart = Math.max(minStart, rows.length - viewCount + maxRightBlank);
  let raw: number;
  if (viewport.first === null) {
    raw = rows.length - viewCount + (viewport.offset ?? 0);
  } else {
    const idx = rows.findIndex(c => c[0] === viewport.first);
    raw = idx >= 0 ? idx + (viewport.offset ?? 0) : rows.length - viewCount;
  }
  const viewStart = Math.max(minStart, Math.min(maxStart, raw));
  const firstIndex = Math.max(0, Math.floor(viewStart));
  const lastIndex = Math.min(rows.length - 1, Math.ceil(viewStart + viewCount) - 1);
  const visibleCount = lastIndex >= firstIndex ? lastIndex - firstIndex + 1 : 0;
  const rightBlank = Math.max(0, viewStart + viewCount - rows.length);
  return { viewStart, viewCount, firstIndex, lastIndex, visibleCount, rightBlank };
}

export function visibleRange(rows: Candle[], viewport: Viewport) {
  const win = viewportWindow(rows, viewport);
  const count = Math.min(rows.length, Math.round(win.viewCount));
  const start = Math.max(0, Math.min(rows.length - count, Math.round(win.viewStart)));
  return { start, count };
}

export function moveViewport(rows: Candle[], viewport: Viewport, shift: number, scale = 1, anchor = 0.5): Viewport {
  const prior = viewportWindow(rows, viewport);
  const minCount = 12;
  const maxCount = Math.min(300, Math.max(60, rows.length + 20));
  const nextCount = scale === 1 ? prior.viewCount : Math.max(minCount, Math.min(maxCount, prior.viewCount * scale));
  const clampedAnchor = Math.min(1, Math.max(0, anchor));
  const target = prior.viewStart + shift + (prior.viewCount - nextCount) * clampedAnchor;
  const minStart = Math.min(0, rows.length - nextCount);
  const maxRightBlank = Math.max(8, nextCount * 0.72);
  const maxStart = Math.max(minStart, rows.length - nextCount + maxRightBlank);
  const clampedStart = Math.max(minStart, Math.min(maxStart, target));
  const trailingStart = rows.length - nextCount;
  if (clampedStart >= trailingStart - 1e-6) {
    const rightOffset = Math.max(0, clampedStart - trailingStart);
    if (rightOffset > 1e-6 || shift >= 0 || viewport.first === null) {
      return { first: null, ...(rightOffset > 1e-6 ? { offset: rightOffset } : {}), count: nextCount };
    }
  }
  const baseIdx = Math.max(0, Math.min(rows.length - 1, Math.floor(clampedStart)));
  const frac = clampedStart - baseIdx;
  return {
    first: rows[baseIdx]?.[0] ?? null,
    ...(Math.abs(frac) > 1e-6 ? { offset: frac } : {}),
    count: nextCount,
  };
}
