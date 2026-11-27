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

export interface Viewport { first: string | null; count: number }
export const initialViewport: Viewport = { first: null, count: 55 };
export function visibleRange(rows: Candle[], viewport: Viewport) {
  const count = Math.min(rows.length, viewport.count), lastStart = rows.length - count;
  const index = viewport.first === null ? lastStart : rows.findIndex(c => c[0] === viewport.first);
  return { start: Math.max(0, Math.min(index, lastStart)), count };
}
export function moveViewport(rows: Candle[], viewport: Viewport, shift: number, scale = 1, anchor = 0.5): Viewport {
  const prior = visibleRange(rows, viewport);
  const count = Math.min(rows.length, Math.max(8, Math.min(400, Math.round(prior.count * scale))));
  const target = prior.start + shift + (prior.count - count) * Math.min(1, Math.max(0, anchor));
  const start = Math.max(0, Math.min(rows.length - count, Math.round(target)));
  return { first: start + count === rows.length && target >= start && shift >= 0 ? null : rows[start]?.[0] ?? null, count };
}
