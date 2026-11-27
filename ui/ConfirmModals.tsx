import { t as translate } from "nsh/i18n";
import { effect, Keyboard, signal, Text, View } from "nsh";
import { Dialog, Input } from "nsh/base";
import { decimal, units, validateClose } from "../cfd/model";
import type { Instrument, Order, PlaceOrder, Position } from "../cfd/model";
import { formatSignedMoney, fractionCloseQty } from "./format";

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
      onClose={() => Keyboard.dismiss()}
      backdropClass="bg-black/60"
      class="w-[360px] max-w-[92%] rounded-xl border border-border bg-card p-4 gap-3"
      style={{ margin: "auto", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)" }}
    >
      <If when={props.order()}>
        {(o) => {
          const isBuy = () => o().side === "buy";
          return (
            <View class="gap-3">
              <View class="gap-0.5">
                <Text class="text-sm font-semibold text-foreground">{translate("confirm.order")}</Text>
                <Text class="text-[11px] text-muted-foreground">
                  {translate("confirm.review")}
                </Text>
              </View>

              <View class="border-y border-border/70 py-2.5 gap-1.5">
                <View class="flex-row items-center justify-between">
                  <Text class="text-[11px] text-muted-foreground">{translate("order.symbol")}</Text>
                  <Text testID="confirm-symbol" class="text-xs font-semibold text-foreground">
                    {o().symbol}
                  </Text>
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-[11px] text-muted-foreground">{translate("order.side")}</Text>
                  <Text
                    class="text-xs font-semibold"
                    classList={{
                      "text-emerald-500": isBuy(),
                      "text-rose-500": !isBuy(),
                    }}
                  >
                    {isBuy() ? translate("order.buyLong") : translate("order.sellShort")}
                  </Text>
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-[11px] text-muted-foreground">{translate("order.type")}</Text>
                  <Text class="text-xs font-medium text-foreground">
                    {o().orderType === "market" ? translate("order.market") : translate("order.limit")}
                  </Text>
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-[11px] text-muted-foreground">{translate("order.quantity")}</Text>
                  <Text class="text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {o().qty}{" "}{translate("unit.lots")}
                  </Text>
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-[11px] text-muted-foreground">{translate("order.price")}</Text>
                  <Text class="text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {o().orderType === "limit" ? o().price : translate("order.marketReference", { price: props.referencePrice() })}
                  </Text>
                </View>
                <If when={!!o().takeProfit || !!o().stopLoss}>
                  <View class="flex-row items-center justify-between">
                    <Text class="text-[11px] text-muted-foreground">{translate("order.stops")}</Text>
                    <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                      {o().takeProfit ?? "--"} / {o().stopLoss ?? "--"}
                    </Text>
                  </View>
                </If>
              </View>

              <View class="flex-row items-center justify-end gap-2">
                <View
                  testID="confirm-order-cancel"
                  role="button"
                  onPress={() => { if (!props.busy()) props.onCancel(); }}
                  class="px-3 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
                >
                  <Text class="text-xs font-medium text-foreground">{translate("common.cancel")}</Text>
                </View>
                <View
                  testID="confirm-order-submit"
                  role="button"
                  accessibilityState={{ disabled: props.busy() }}
                  onPress={() => { if (!props.busy()) props.onConfirm(); }}
                  class="px-3.5 py-1.5 rounded-md cursor-pointer"
                  classList={{
                    "bg-emerald-600 hover:bg-emerald-500": isBuy(),
                    "bg-rose-600 hover:bg-rose-500": !isBuy(),
                    "opacity-50": props.busy(),
                  }}
                >
                  <Text class="text-xs font-semibold text-white">
                    {props.busy() ? translate("order.submitting") : isBuy() ? translate("order.confirmBuy") : translate("order.confirmSell")}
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
      onClose={() => Keyboard.dismiss()}
      backdropClass="bg-black/60"
      class="w-[350px] max-w-[92%] rounded-xl border border-border bg-card p-4 gap-3"
      style={{ margin: "auto", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)" }}
    >
      <If when={props.order()}>
        {(o) => (
          <View class="gap-3">
            <View class="gap-0.5">
              <Text class="text-sm font-semibold text-foreground">{translate("cancel.title")}</Text>
              <Text class="text-[11px] text-muted-foreground">
                {translate("cancel.hint")}
              </Text>
            </View>

            <View class="border-y border-border/70 py-2.5 gap-1.5">
              <View class="flex-row justify-between">
                <Text class="text-[11px] text-muted-foreground">{translate("order.symbol")}</Text>
                <Text class="text-xs font-semibold text-foreground">{o().symbol}</Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-[11px] text-muted-foreground">{translate("order.id")}</Text>
                <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {o().orderId}
                </Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-[11px] text-muted-foreground">{translate("order.requestId")}</Text>
                <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {o().trxId}
                </Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-[11px] text-muted-foreground">{translate("order.details")}</Text>
                <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {o().side === "buy" ? translate("side.buy") : translate("side.sell")} {o().qty}{" "}{translate("order.lotsAt")}{" "}{o().price}
                </Text>
              </View>
            </View>

            <View class="flex-row items-center justify-end gap-2">
              <View
                testID="cancel-dialog-back"
                role="button"
                onPress={() => { if (!props.busy()) props.onCancel(); }}
                class="px-3 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
              >
                <Text class="text-xs font-medium text-foreground">{translate("cancel.keep")}</Text>
              </View>
              <View
                testID="cancel-dialog-confirm"
                role="button"
                accessibilityState={{ disabled: props.busy() }}
                onPress={() => { if (!props.busy()) props.onConfirm(o()); }}
                class="px-3.5 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 cursor-pointer"
                classList={{ "opacity-50": props.busy() }}
              >
                <Text class="text-xs font-semibold text-white">
                  {props.busy() ? translate("cancel.pending") : translate("cancel.confirm")}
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
    if (!value) return translate("close.enterQty");
    try {
      validateClose(pos, value, inst);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : translate("close.invalid");
    }
  };

  const remainingText = () => {
    const pos = props.position();
    if (!pos || validationError()) return null;
    try {
      const rem = units(pos.qty) - units(closeQty().trim());
      return rem === 0n ? translate("close.fullEstimate") : translate("close.partialEstimate", { remaining: decimal(rem) });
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
      onClose={() => Keyboard.dismiss()}
      backdropClass="bg-black/60"
      class="w-[370px] max-w-[92%] rounded-xl border border-border bg-card p-4 gap-3"
      style={{ margin: "auto", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)" }}
    >
      <If when={props.position()}>
        {(pos) => (
          <View class="gap-3">
            <View class="gap-0.5">
              <Text class="text-sm font-semibold text-foreground">{translate("close.market")}</Text>
              <Text class="text-[11px] text-muted-foreground">
                {translate("close.hint")}
              </Text>
            </View>

            <View class="border-y border-border/70 py-2.5 gap-1.5">
              <View class="flex-row justify-between">
                <Text class="text-[11px] text-muted-foreground">{translate("position.id")}</Text>
                <Text class="text-xs font-semibold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {pos().positionId}
                </Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-[11px] text-muted-foreground">{translate("position.symbolSide")}</Text>
                <Text class="text-xs font-semibold text-foreground">
                  {pos().symbol} · {pos().side === "buy" ? translate("side.long") : translate("side.short")}
                </Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-[11px] text-muted-foreground">{translate("position.sizeEntry")}</Text>
                <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {pos().qty}{" "}{translate("order.lotsAt")}{" "}{pos().openPrice}
                </Text>
              </View>
              <View class="flex-row justify-between">
                <Text class="text-[11px] text-muted-foreground">{translate("account.unrealized")}</Text>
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

            <View class="gap-1.5">
              <View class="flex-row items-center justify-between">
                <Text class="text-[11px] font-medium text-foreground">{translate("close.quantity")}</Text>
                <If when={props.instrument()}>
                  {(inst) => (
                    <Text class="text-[10px] text-muted-foreground">
                      {translate("common.min")}{" "}{inst().minVolume}{" "}{translate("common.step")}{" "}{inst().stepVolume}
                    </Text>
                  )}
                </If>
              </View>

              <Input
                testID="close-qty-input"
                value={closeQty()}
                onChange={(e) => closeQty.set(e.value)}
                placeholder={translate("close.placeholder")}
                keyboardType="decimal-pad"
                class="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                style={{ fontVariant: ["tabular-nums"] }}
              />

              <View class="flex-row gap-1.5">
                {([
                  ["25%", 1n, 4n],
                  ["50%", 1n, 2n],
                  ["all", 1n, 1n],
                ] as const).map(([label, num, den]) => (
                  <View
                    testID={`close-preset-${label}`}
                    role="button"
                    onPress={() => {
                      const inst = props.instrument();
                      if (inst) closeQty.set(fractionCloseQty(pos().qty, num, den, inst));
                      else closeQty.set(decimal(units(pos().qty) * num / den));
                    }}
                    class="flex-1 py-1 rounded border border-border bg-secondary/50 hover:bg-secondary items-center cursor-pointer"
                  >
                    <Text class="text-[11px] font-medium text-foreground">{label === "all" ? translate("common.all") : label}</Text>
                  </View>
                ))}
              </View>

              <If when={validationError()}>
                {(err) => <Text class="text-[11px] text-rose-500">{err()}</Text>}
              </If>
              <If when={remainingText()}>
                {(rem) => <Text class="text-[11px] text-emerald-500 font-medium">{rem()}</Text>}
              </If>
            </View>

            <View class="flex-row items-center justify-end gap-2">
              <View
                testID="close-dialog-cancel"
                role="button"
                onPress={() => { if (!props.busy()) props.onCancel(); }}
                class="px-3 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
              >
                <Text class="text-xs font-medium text-foreground">{translate("common.cancel")}</Text>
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
                class="px-3.5 py-1.5 rounded-md bg-amber-600 hover:bg-amber-500 cursor-pointer"
                classList={{ "opacity-50": props.busy() || validationError() !== null }}
              >
                <Text class="text-xs font-semibold text-white">
                  {props.busy() ? translate("close.pending") : translate("close.confirm")}
                </Text>
              </View>
            </View>
          </View>
        )}
      </If>
    </Dialog>
  );
}

export interface ProtectionConfirmDraft {
  position: Position;
  kind: "tp" | "sl";
  price: string;
}

export interface ProtectionConfirmDialogProps {
  draft: () => ProtectionConfirmDraft | null;
  instrument: () => Instrument | undefined;
  busy: () => boolean;
  onCancel: () => void;
  onConfirm: (draft: ProtectionConfirmDraft) => void;
}

export function ProtectionConfirmDialog(props: ProtectionConfirmDialogProps) {
  return (
    <Dialog
      testID="protection-confirm-dialog"
      open={props.draft() !== null}
      animation="fade"
      closeOnEscape={!props.busy()}
      closeOnBackdropPress={!props.busy()}
      onOpenChange={(e) => {
        if (!e.open && !props.busy()) props.onCancel();
      }}
      onClose={() => Keyboard.dismiss()}
      backdropClass="bg-black/60"
      class="w-[360px] max-w-[92%] rounded-xl border border-border bg-card p-4 gap-3"
      style={{ margin: "auto", boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)" }}
    >
      <If when={props.draft()}>
        {(d) => {
          const isTp = () => d().kind === "tp";
          const pos = () => d().position;
          const prevVal = () => {
            const raw = isTp() ? pos().takeProfit : pos().stopLoss;
            return raw && Number(raw) > 0 ? raw : undefined;
          };
          const estPnl = () => {
            const cs = Number(props.instrument()?.contractSize);
            const qty = Number(pos().qty);
            const open = Number(pos().openPrice);
            const target = Number(d().price);
            if (!Number.isFinite(cs) || cs <= 0 || !Number.isFinite(qty) || !Number.isFinite(open) || !Number.isFinite(target)) {
              return null;
            }
            return (pos().side === "buy" ? target - open : open - target) * qty * cs;
          };
          return (
            <View class="gap-3">
              <View class="gap-0.5">
                <Text class="text-sm font-semibold text-foreground">
                  {prevVal() ? (isTp() ? translate("protection.adjustTpConfirm") : translate("protection.adjustSlConfirm")) : (isTp() ? translate("protection.setTpConfirm") : translate("protection.setSlConfirm"))}
                </Text>
                <Text class="text-[11px] text-muted-foreground">
                  {translate("protection.updateHint", { positionId: pos().positionId, kind: translate(isTp() ? "protection.tp" : "protection.sl") })}
                </Text>
              </View>

              <View class="border-y border-border/70 py-2.5 gap-1.5">
                <View class="flex-row justify-between">
                  <Text class="text-[11px] text-muted-foreground">{translate("position.symbolSide")}</Text>
                  <Text class="text-xs font-semibold text-foreground">
                    {pos().symbol} · {pos().side === "buy" ? translate("side.long") : translate("side.short")} {pos().qty} {translate("unit.lots")}
                  </Text>
                </View>
                <View class="flex-row justify-between">
                  <Text class="text-[11px] text-muted-foreground">{translate("position.entryPrice")}</Text>
                  <Text class="text-xs font-medium text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {pos().openPrice}
                  </Text>
                </View>
                <If when={prevVal()}>
                  {(prev) => (
                    <View class="flex-row justify-between">
                      <Text class="text-[11px] text-muted-foreground">{translate("protection.previousPrice", { kind: translate(isTp() ? "protection.tp" : "protection.sl") })}</Text>
                      <Text class="text-xs font-medium text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                        {prev()}
                      </Text>
                    </View>
                  )}
                </If>
                <View class="flex-row justify-between">
                  <Text class="text-[11px] text-muted-foreground">{translate("protection.targetPrice", { kind: translate(isTp() ? "protection.tp" : "protection.sl") })}</Text>
                  <Text
                    testID="protection-target-price"
                    class="text-xs font-bold"
                    style={{ fontVariant: ["tabular-nums"] }}
                    classList={{
                      "text-emerald-500": isTp(),
                      "text-rose-500": !isTp(),
                    }}
                  >
                    {d().price}
                  </Text>
                </View>
                <If when={estPnl() !== null}>
                  <View class="flex-row justify-between">
                    <Text class="text-[11px] text-muted-foreground">{translate("protection.estimatedPnl")}</Text>
                    <Text
                      class="text-xs font-semibold"
                      style={{ fontVariant: ["tabular-nums"] }}
                      classList={{
                        "text-emerald-500": (estPnl() ?? 0) >= 0,
                        "text-rose-500": (estPnl() ?? 0) < 0,
                      }}
                    >
                      {formatSignedMoney(String(estPnl()))} USD
                    </Text>
                  </View>
                </If>
              </View>

              <View class="flex-row items-center justify-end gap-2">
                <View
                  testID="protection-dialog-cancel"
                  role="button"
                  onPress={() => { if (!props.busy()) props.onCancel(); }}
                  class="px-3 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 cursor-pointer"
                >
                  <Text class="text-xs font-medium text-foreground">{translate("common.cancel")}</Text>
                </View>
                <View
                  testID="protection-dialog-confirm"
                  role="button"
                  accessibilityState={{ disabled: props.busy() }}
                  onPress={() => { if (!props.busy()) props.onConfirm(d()); }}
                  class="px-3.5 py-1.5 rounded-md cursor-pointer"
                  classList={{
                    "bg-emerald-600 hover:bg-emerald-500": isTp(),
                    "bg-rose-600 hover:bg-rose-500": !isTp(),
                    "opacity-50": props.busy(),
                  }}
                >
                  <Text class="text-xs font-semibold text-white">
                    {props.busy() ? translate("order.submitting") : isTp() ? translate("protection.confirmTp") : translate("protection.confirmSl")}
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
