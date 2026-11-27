import { Canvas, colorScheme, Image, Path2D, token, View } from "nsh";
import appIcon from "../assets/icon.svg";

export interface AppLogoProps {
  size?: number;
  testID?: string;
}

export function AppLogo(props: AppLogoProps) {
  const size = () => props.size ?? 24;
  const radius = () => Math.max(4, Math.round(size() * 0.225));
  return (
    <View
      testID={props.testID}
      accessibilityLabel="Bitget CFD"
      class="overflow-hidden border border-border/60 shrink-0"
      style={{ width: size(), height: size(), borderRadius: radius() }}
    >
      <Image src={appIcon} class="w-full h-full" />
    </View>
  );
}

// Exact Lucide 24x24 stroke geometry (ISC licensed, lucide.dev)
const LUCIDE_PATHS = {
  "loader-circle": ["M12 2a10 10 0 1 0 10 10"],
  "refresh-cw": [
    "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",
    "M21 3v5h-5",
    "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",
    "M8 16H3v5",
  ],
  "sun": [
    "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
    "M12 2v2",
    "M12 20v2",
    "m4.93 4.93 1.41 1.41",
    "m17.66 17.66 1.41 1.41",
    "M2 12h2",
    "M20 12h2",
    "m6.34 17.66-1.41 1.41",
    "m19.07 4.93-1.41 1.41",
  ],
  "moon": [
    "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z",
  ],
  "key-round": [
    "M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z",
    "M16.5 8a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1z",
  ],
  "x": [
    "M18 6 6 18",
    "m6 6 12 12",
  ],
  "check": [
    "M20 6 9 17l-5-5",
  ],
  "check-circle": [
    "M22 11.08V12a10 10 0 1 1-5.93-9.14",
    "m9 11 3 3L22 4",
  ],
  "alert-triangle": [
    "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  "alert-circle": [
    "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z",
    "M12 8v4",
    "M12 16h.01",
  ],
  "chevron-up": ["m18 15-6-6-6 6"],
  "chevron-down": ["m6 9 6 6 6-6"],
  "chevron-left": [
    "m15 18-6-6 6-6",
  ],
  "chevron-right": [
    "m9 18 6-6-6-6",
  ],
  "arrow-up-right": [
    "M7 7h10v10",
    "M7 17 17 7",
  ],
  "plus": [
    "M5 12h14",
    "M12 5v14",
  ],
  "minus": [
    "M5 12h14",
  ],
  "trash-2": [
    "M3 6h18",
    "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6",
    "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2",
    "M10 11v6",
    "M14 11v6",
  ],
  "download": [
    "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4",
    "m7 10 5 5 5-5",
    "M12 15V3",
  ],
  "maximize-2": [
    "M15 3h6v6",
    "M9 21H3v-6",
    "M21 3l-7 7",
    "M3 21l7-7",
  ],
  "minimize-2": [
    "M4 14h6v6",
    "M20 10h-6V4",
    "M14 10l7-7",
    "M3 21l7-7",
  ],
  "wifi-off": [
    "M12 20h.01",
    "M8.5 16.429a5 5 0 0 1 7 0",
    "M5 12.859a10 10 0 0 1 5.17-2.69",
    "M19 12.859a10 10 0 0 0-2.007-1.523",
    "M2 8.82a15 15 0 0 1 4.177-2.643",
    "M22 8.82a15 15 0 0 0-11.288-3.764",
    "m2 2 20 20",
  ],
  "settings": [
    "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z",
    "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  ],
  "shield-check": [
    "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
    "m9 12 2 2 4-4",
  ],
  "layout-dashboard": [
    "M4 3h6a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z",
    "M14 3h6a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z",
    "M14 12h6a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z",
    "M4 16h6a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z",
  ],
  "palette": [
    "M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z",
    "M13.5 6.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1z",
    "M17.5 10.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1z",
    "M6.5 12.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1z",
    "M8.5 7.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1z",
  ],
  "monitor": [
    "M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
    "M8 21h8",
    "M12 17v4",
  ],
  "rotate-ccw": [
    "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8",
    "M3 3v5h5",
  ],
} as const;

export type IconName = keyof typeof LUCIDE_PATHS;
export type IconTone = "foreground" | "muted" | "primary" | "emerald" | "rose" | "amber" | "white" | "primary-foreground";

const compiledPaths = new Map<IconName, Path2D[]>();

function getPaths(name: IconName): Path2D[] {
  let list = compiledPaths.get(name);
  if (!list) {
    list = LUCIDE_PATHS[name].map((d) => new Path2D(d));
    compiledPaths.set(name, list);
  }
  return list;
}

function resolveColor(tone: IconTone, dark: boolean): string {
  switch (tone) {
    case "foreground": return token("foreground") || (dark ? "#E2E8F0" : "#0F172A");
    case "muted": return token("muted-foreground") || (dark ? "#94A3B8" : "#64748B");
    case "primary": return token("primary") || (dark ? "#F8FAFC" : "#0F172A");
    case "emerald": return "#10B981";
    case "rose": return "#F43F5E";
    case "amber": return "#F59E0B";
    case "white": return "#FFFFFF";
    case "primary-foreground": return token("primary-foreground") || (dark ? "#0F172A" : "#F8FAFC");
  }
}

export interface LucideIconProps {
  name: IconName;
  size?: number;
  tone?: IconTone;
  strokeWidth?: number;
}

export function LucideIcon(props: LucideIconProps) {
  const size = () => props.size ?? 14;
  return (
    <Canvas
      style={{ width: size(), height: size() }}
      draw={(cx, box) => {
        const s = Math.min(box.width, box.height);
        if (s <= 0) return;
        const scale = s / 24;
        const dark = colorScheme() === "dark";
        const color = resolveColor(props.tone ?? "foreground", dark);
        cx.clearRect(0, 0, box.width, box.height);
        cx.save();
        cx.scale(scale, scale);
        cx.strokeStyle = color;
        cx.lineWidth = props.strokeWidth ?? 2;
        cx.lineCap = "round";
        cx.lineJoin = "round";
        for (const path of getPaths(props.name)) {
          cx.stroke(path);
        }
        cx.restore();
      }}
    />
  );
}
