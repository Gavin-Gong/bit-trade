import { effect, signal, Text, View } from "nsh";
import { Dialog, Input } from "nsh/base";
import { decimal, units, validateClose } from "../cfd/model";
import type { Instrument, Order, PlaceOrder, Position } from "../cfd/model";
import type { PendingTrade } from "../cfd/session";
import { formatSignedMoney, fractionCloseQty, pendingKindLabel } from "./format";

export interface OrderConfirmDialogProps {
  order: () => PlaceOrder | null;
  referencePrice: () => string;
  busy: () => boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function OrderConfirmDialog(props: OrderConfirmDialogProps) {
  return (
    <Dialog
      testID="order-confirm-dialog"
      open={props.order() !== null}
      animation="fade"
      closeOnEscape={!props.busy()}
      closeOnBackdropPress={!props.busy()}
      onOpenChange={(e) => {
        if (!e.open && !props.busy()) props.onCancel();
      }}
      backdropClass="bg-black/60"
      class="w-[400px] max-w-[92%] rounded-xl border border-border bg-card p-5 gap-4"
      style={{ margin: "auto", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)" }}
    >
      <If when={props.order()}>
        {(o) => {
          const isBuy = () => o().side === "buy";
          return (
            <View class="gap-4">
              <View class="gap-1">
                <Text class="text-base font-semibold text-foreground">确认提交 CFD 订单</Text>
                <Text class="text-xs text-muted-foreground">
                  请核对完整品种代码、方向、数量与价格类型。提交后如超时将进入待核对状态，不会自动重发。
                </Text>
              </View>

              <View class="rounded-lg border border-border bg-muted/35 p-3.5 gap-2.5">
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs text-muted-foreground">品种代码</Text>
                  <Text testID="confirm-symbol" class="text-sm font-semibold text-foreground">
                    {o().symbol}
                  </Text>
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs text-muted-foreground">交易方向</Text>
                  <View
                    class="px-2 py-0.5 rounded"
                    classList={{
                      "bg-emerald-500/15": isBuy(),
                      "bg-rose-500/15": !isBuy(),
                    }}
                  >
                    <Text
                      class="text-xs font-semibold"
                      classList={{
                        "text-emerald-500": isBuy(),
                        "text-rose-500": !isBuy(),
                      }}
                    >
                      {isBuy() ? "买入 / 做多" : "卖出 / 做空"}
                    </Text>
                  </View>
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs text-muted-foreground">订单类型</Text>
                  <Text class="text-xs font-medium text-foreground">
                    {o().orderType === "market" ? "市价单 (Market)" : "限价单 (Limit)"}
                  </Text>
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs text-muted-foreground">委托数量</Text>
                  <Text class="text-sm font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {o().qty} 手
                  </Text>
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs text-muted-foreground">委托价格</Text>
                  <Text class="text-sm font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {o().orderType === "limit" ? o().price : `市价 (参考 ${props.referencePrice()})`}
                  </Text>
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs text-muted-foreground">止盈 (TP)</Text>
                  <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {o().takeProfit ?? "未设置"}
                  </Text>
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs text-muted-foreground">止损 (SL)</Text>
                  <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {o().stopLoss ?? "未设置"}
                  </Text>
                </View>
              </View>

              <View class="flex-row items-center justify-end gap-2.5">
                <View
                  testID="confirm-order-cancel"
                  role="button"
                  onPress={() => { if (!props.busy()) props.onCancel(); }}
                  class="px-4 py-2 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
                >
                  <Text class="text-xs font-medium text-foreground">取消</Text>
                </View>
                <View
                  testID="confirm-order-submit"
                  role="button"
                  accessibilityState={{ disabled: props.busy() }}
                  onPress={() => { if (!props.busy()) props.onConfirm(); }}
                  class="px-4 py-2 rounded-md cursor-pointer"
                  classList={{
                    "bg-emerald-600 hover:bg-emerald-500": isBuy(),
                    "bg-rose-600 hover:bg-rose-500": !isBuy(),
                    "opacity-50": props.busy(),
                  }}
                >
                  <Text class="text-xs font-semibold text-white">
                    {props.busy() ? "正在提交..." : isBuy() ? "确认买入下单" : "确认卖出下单"}
                  </Text>
                </View>
              </View>
            </View>
          );
        }}
      </If>
    </Dialog>
  );
}

export interface CancelConfirmDialogProps {
  order: () => Order | null;
  busy: () => boolean;
  onCancel: () => void;
  onConfirm: (order: Order) => void;
}

export function CancelConfirmDialog(props: CancelConfirmDialogProps) {
  return (
    <Dialog
      testID="cancel-confirm-dialog"
      open={props.order() !== null}
      animation="fade"
      closeOnEscape={!props.busy()}
      closeOnBackdropPress={!props.busy()}
      onOpenChange={(e) => {
        if (!e.open && !props.busy()) props.onCancel();
      }}
      backdropClass="bg-black/60"
      class="w-[380px] max-w-[92%] rounded-xl border border-border bg-card p-5 gap-4"
      style={{ margin: "auto", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)" }}
    >
      <If when={props.order()}>
        {(o) => (
          <View class="gap-4">
            <View class="gap-1">
              <Text class="text-base font-semibold text-foreground">确认撤销挂单</Text>
              <Text class="text-xs text-muted-foreground">
                按交易所订单号执行单笔撤单；若订单此时已成交，将返回最新成交状态。
              </Text>
            </View>

            <View class="rounded-lg border border-border bg-muted/35 p-3.5 gap-2">
              <View class="flex-row justify-between">
                <Text class="text-xs text-muted-foreground">品种</Text>
                <Text class="text-xs font-semibold text-foreground">{o().symbol}</Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-xs text-muted-foreground">订单号 (orderId)</Text>
                <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {o().orderId}
                </Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-xs text-muted-foreground">请求号 (trxId)</Text>
                <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {o().trxId}
                </Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-xs text-muted-foreground">委托详情</Text>
                <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {o().side === "buy" ? "买入" : "卖出"} {o().qty} 手 @ {o().price}
                </Text>
              </View>
            </View>

            <View class="flex-row items-center justify-end gap-2.5">
              <View
                testID="cancel-dialog-back"
                role="button"
                onPress={() => { if (!props.busy()) props.onCancel(); }}
                class="px-4 py-2 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
              >
                <Text class="text-xs font-medium text-foreground">暂不撤单</Text>
              </View>
              <View
                testID="cancel-dialog-confirm"
                role="button"
                accessibilityState={{ disabled: props.busy() }}
                onPress={() => { if (!props.busy()) props.onConfirm(o()); }}
                class="px-4 py-2 rounded-md bg-rose-600 hover:bg-rose-500 cursor-pointer"
                classList={{ "opacity-50": props.busy() }}
              >
                <Text class="text-xs font-semibold text-white">
                  {props.busy() ? "撤单中..." : "确认撤单"}
                </Text>
              </View>
            </View>
          </View>
        )}
      </If>
    </Dialog>
  );
}

export interface ClosePositionDialogProps {
  position: () => Position | null;
  instrument: () => Instrument | undefined;
  busy: () => boolean;
  onCancel: () => void;
  onConfirm: (position: Position, qty: string) => void;
}

export function ClosePositionDialog(props: ClosePositionDialogProps) {
  const closeQty = signal("");

  effect(() => {
    const pos = props.position();
    if (pos) closeQty.set(pos.qty);
  });

  const validationError = () => {
    const pos = props.position();
    const inst = props.instrument();
    if (!pos) return null;
    const value = closeQty().trim();
    if (!value) return "请输入平仓手数";
    try {
      validateClose(pos, value, inst);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "平仓参数无效";
    }
  };

  const remainingText = () => {
    const pos = props.position();
    if (!pos || validationError()) return null;
    try {
      const rem = units(pos.qty) - units(closeQty().trim());
      return rem === 0n ? "预计剩余：0 手（全部平仓）" : `预计剩余：${decimal(rem)} 手（部分平仓）`;
    } catch {
      return null;
    }
  };

  return (
    <Dialog
      testID="close-position-dialog"
      open={props.position() !== null}
      animation="fade"
      closeOnEscape={!props.busy()}
      closeOnBackdropPress={!props.busy()}
      onOpenChange={(e) => {
        if (!e.open && !props.busy()) props.onCancel();
      }}
      backdropClass="bg-black/60"
      class="w-[410px] max-w-[92%] rounded-xl border border-border bg-card p-5 gap-4"
      style={{ margin: "auto", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)" }}
    >
      <If when={props.position()}>
        {(pos) => (
          <View class="gap-4">
            <View class="gap-1">
              <Text class="text-base font-semibold text-foreground">市价平仓</Text>
              <Text class="text-xs text-muted-foreground">
                按所选持仓编号提交市价平仓，支持部分平仓或全部平仓。
              </Text>
            </View>

            <View class="rounded-lg border border-border bg-muted/35 p-3.5 gap-2">
              <View class="flex-row justify-between">
                <Text class="text-xs text-muted-foreground">持仓编号 (positionId)</Text>
                <Text class="text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {pos().positionId}
                </Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-xs text-muted-foreground">品种 / 方向</Text>
                <Text class="text-xs font-semibold text-foreground">
                  {pos().symbol} · {pos().side === "buy" ? "多头" : "空头"}
                </Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-xs text-muted-foreground">当前持仓 / 开仓价</Text>
                <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {pos().qty} 手 @ {pos().openPrice}
                </Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-xs text-muted-foreground">当前浮动盈亏</Text>
                <Text
                  class="text-xs font-semibold"
                  style={{ fontVariant: ["tabular-nums"] }}
                  classList={{
                    "text-emerald-500": Number(pos().unrealizedPnl) >= 0,
                    "text-rose-500": Number(pos().unrealizedPnl) < 0,
                  }}
                >
                  {formatSignedMoney(pos().unrealizedPnl)} USD
                </Text>
              </View>
            </View>

            <View class="gap-2">
              <View class="flex-row items-center justify-between">
                <Text class="text-xs font-medium text-foreground">平仓手数</Text>
                <If when={props.instrument()}>
                  {(inst) => (
                    <Text class="text-[11px] text-muted-foreground">
                      最小 {inst().minVolume} · 步长 {inst().stepVolume}
                    </Text>
                  )}
                </If>
              </View>

              <Input
                testID="close-qty-input"
                value={closeQty()}
                onChange={(e) => closeQty.set(e.value)}
                placeholder="输入平仓手数"
                keyboardType="decimal-pad"
                class="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                style={{ fontVariant: ["tabular-nums"] }}
              />

              <View class="flex-row gap-2">
                {([
                  ["25%", 1n, 4n],
                  ["50%", 1n, 2n],
                  ["全部", 1n, 1n],
                ] as const).map(([label, num, den]) => (
                  <View
                    testID={`close-preset-${label}`}
                    role="button"
                    onPress={() => {
                      const inst = props.instrument();
                      if (inst) closeQty.set(fractionCloseQty(pos().qty, num, den, inst));
                      else closeQty.set(decimal(units(pos().qty) * num / den));
                    }}
                    class="flex-1 py-1.5 rounded-md border border-border bg-secondary/60 hover:bg-secondary items-center cursor-pointer"
                  >
                    <Text class="text-xs font-medium text-foreground">{label}</Text>
                  </View>
                ))}
              </View>

              <If when={validationError()}>
                {(err) => <Text class="text-xs text-rose-500">{err()}</Text>}
              </If>
              <If when={remainingText()}>
                {(rem) => <Text class="text-xs text-emerald-500 font-medium">{rem()}</Text>}
              </If>
            </View>

            <View class="flex-row items-center justify-end gap-2.5">
              <View
                testID="close-dialog-cancel"
                role="button"
                onPress={() => { if (!props.busy()) props.onCancel(); }}
                class="px-4 py-2 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
              >
                <Text class="text-xs font-medium text-foreground">取消</Text>
              </View>
              <View
                testID="close-dialog-confirm"
                role="button"
                accessibilityState={{ disabled: props.busy() || validationError() !== null }}
                onPress={() => {
                  if (!props.busy() && validationError() === null) {
                    props.onConfirm(pos(), closeQty().trim());
                  }
                }}
                class="px-4 py-2 rounded-md bg-amber-600 hover:bg-amber-500 cursor-pointer"
                classList={{ "opacity-50": props.busy() || validationError() !== null }}
              >
                <Text class="text-xs font-semibold text-white">
                  {props.busy() ? "平仓中..." : "确认市价平仓"}
                </Text>
              </View>
            </View>
          </View>
        )}
      </If>
    </Dialog>
  );
}

export interface AcknowledgeReviewDialogProps {
  pending: () => PendingTrade | null;
  open: () => boolean;
  busy: () => boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function AcknowledgeReviewDialog(props: AcknowledgeReviewDialogProps) {
  return (
    <Dialog
      testID="ack-review-dialog"
      open={props.open() && props.pending() !== null}
      animation="fade"
      closeOnEscape={!props.busy()}
      closeOnBackdropPress={!props.busy()}
      onOpenChange={(e) => {
        if (!e.open && !props.busy()) props.onCancel();
      }}
      backdropClass="bg-black/60"
      class="w-[400px] max-w-[92%] rounded-xl border border-amber-500/40 bg-card p-5 gap-4"
      style={{ margin: "auto", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)" }}
    >
      <If when={props.pending()}>
        {(p) => (
          <View class="gap-4">
            <View class="gap-1">
              <Text class="text-base font-semibold text-foreground">确认解除待核对锁定</Text>
              <Text class="text-xs text-muted-foreground">
                解除后将重新允许提交新订单、撤单与平仓。请先确认你已在「订单」与「账户与持仓」中核实该笔操作结果。
              </Text>
            </View>
            <View class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 gap-1">
              <Text class="text-xs font-medium text-amber-500">
                待核对操作：{pendingKindLabel(p().kind)} · {p().symbol}
              </Text>
              <Text class="text-xs text-muted-foreground">
                {p().trxId
                  ? `请求号 trxId: ${p().trxId}`
                  : p().orderId
                    ? `订单号 orderId: ${p().orderId}`
                    : p().positionId
                      ? `持仓号 positionId: ${p().positionId}`
                      : "未收到交易所回执号，需人工核对订单和持仓。"}
              </Text>
            </View>
            <View class="flex-row justify-end gap-2.5">
              <View
                testID="ack-dialog-cancel"
                role="button"
                onPress={props.onCancel}
                class="px-4 py-2 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
              >
                <Text class="text-xs font-medium text-foreground">返回核对</Text>
              </View>
              <View
                testID="ack-dialog-confirm"
                role="button"
                onPress={() => { if (!props.busy()) props.onConfirm(); }}
                class="px-4 py-2 rounded-md bg-amber-600 hover:bg-amber-500 cursor-pointer"
              >
                <Text class="text-xs font-semibold text-white">我已核实，解除锁定</Text>
              </View>
            </View>
          </View>
        )}
      </If>
    </Dialog>
  );
}
