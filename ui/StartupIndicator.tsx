import { t as translate } from "nsh/i18n";
import { createMotion, effect, signal, View } from "nsh";
import { AppLogo, LucideIcon } from "./Icons";

export function StartupIndicator() {
  const visible = signal(false);
  const motion = createMotion();
  effect(() => {
    const timer = setTimeout(() => {
      visible.set(true);
      void motion.play("spin");
    }, 250);
    return () => {
      clearTimeout(timer);
      motion.stop();
    };
  });
  return (
    <If when={visible()}>
      <View testID="startup-indicator" role="progressbar" accessibilityLabel={translate("connection.connecting")}
        class="flex-1 items-center justify-center gap-4">
        <AppLogo size={48} />
        <View style={motion.style}>
          <LucideIcon name="loader-circle" size={18} tone="muted" />
        </View>
      </View>
    </If>
  );
}
