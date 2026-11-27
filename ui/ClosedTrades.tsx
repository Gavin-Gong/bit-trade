import { batch, Scroll, signal, Text, View } from "nsh";
import type { CfdSession, ClosedTrade } from "../cfd";
import { formatShortDateTime, formatSignedMoney } from "./format";

export function ClosedTrades(props: { session: CfdSession; symbol: () => string | undefined }) {
  const trades = signal<ClosedTrade[]>([]);
  const cursor = signal<string | undefined>(undefined);
  const loading = signal(false);
  const error = signal("");
  let end = Date.now();
  async function load(more: boolean) {
    if (loading()) return;
    if (!more) end = Date.now();
    loading.set(true);
    error.set("");
    try {
      const page = await props.session.closedTrades(end - 30 * 86_400_000, end, more ? cursor() : undefined);
      batch(() => {
        trades.set(more ? [...trades(), ...page.trades] : page.trades);
        cursor.set(page.nextCursor);
      });
    } catch (e) {
      error.set(e instanceof Error ? e.message : "平仓记录读取失败");
    } finally { loading.set(false); }
  }
  void load(false);
  const visible = () => trades().filter(t => !props.symbol() || t.symbol === props.symbol());
  return (
    <Scroll testID="closed-trades" class="flex-1" contentClass="px-3 py-1 gap-1">
      <View class="flex-row justify-between items-center">
        <Text class="text-[10px] text-muted-foreground">近 30 天 · 已实现净盈亏（USD）</Text>
        <View role="button" accessibilityLabel="刷新平仓记录" onPress={() => { void load(false); }} class="cursor-pointer p-1">
          <Text class="text-[11px] text-primary">刷新</Text>
        </View>
      </View>
      <Each of={visible()} key={t => t.id}>{t => (
        <View testID={`closed-trade-${t().orderId}`} class="flex-row items-center justify-between gap-2 border-b border-border/40 py-1">
          <View>
            <Text class="text-xs font-semibold text-foreground">{t().symbol} · {t().qty} 手</Text>
            <Text class="text-[10px] text-muted-foreground">{formatShortDateTime(t().time)} · #{t().orderId}</Text>
          </View>
          <Text class="text-[11px] text-muted-foreground">{t().openPrice} → {t().closePrice}</Text>
          <Text class="text-xs font-semibold" classList={{ "text-emerald-500": Number(t().netPnl) >= 0, "text-rose-500": Number(t().netPnl) < 0 }}>
            {formatSignedMoney(t().netPnl)}
          </Text>
        </View>
      )}</Each>
      <If when={!!error()}><Text class="text-[11px] text-rose-500">{error()}</Text></If>
      <If when={!loading() && !error() && !visible().length}>
        <Text class="text-[11px] text-muted-foreground">{cursor() ? "本页暂无平仓记录" : "暂无平仓记录"}</Text>
      </If>
      <If when={loading()}><Text class="text-[11px] text-muted-foreground">正在读取…</Text></If>
      <If when={!!cursor() && !loading()}><View role="button" onPress={() => { void load(true); }} class="items-center p-1 cursor-pointer">
        <Text class="text-[11px] text-primary">加载更多</Text>
      </View></If>
    </Scroll>
  );
}
