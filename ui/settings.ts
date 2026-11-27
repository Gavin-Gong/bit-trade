import { batch, setColorScheme, setTheme, signal, Storage } from "nsh";
import type { Theme } from "nsh";

export type AppearanceMode = "system" | "light" | "dark";
export type ThemePresetId = "default" | "bitget" | "ocean" | "gold" | "emerald";
export type RefreshIntervalMs = 500 | 1000 | 2000 | 3000 | 5000 | 10000 | 0;
export type MarketPanelKey = "list" | "chart" | "order" | "positions";
export type SettingsTab = "trading" | "market" | "appearance" | "bitget";

export interface MarketPanels {
  list: boolean;
  chart: boolean;
  order: boolean;
  positions: boolean;
}

export interface AppSettingsData {
  confirmOrder: boolean;
  confirmCancel: boolean;
  confirmClose: boolean;
  confirmProtection: boolean;
  quoteRefreshMs: RefreshIntervalMs;
  panels: MarketPanels;
  theme: ThemePresetId;
  appearance: AppearanceMode;
}

export const DEFAULT_PANELS: MarketPanels = {
  list: true,
  chart: true,
  order: true,
  positions: true,
};

export const DEFAULT_SETTINGS: AppSettingsData = {
  confirmOrder: true,
  confirmCancel: true,
  confirmClose: true,
  confirmProtection: true,
  quoteRefreshMs: 1000,
  panels: { ...DEFAULT_PANELS },
  theme: "default",
  appearance: "system",
};

export const REFRESH_INTERVAL_OPTIONS: { ms: RefreshIntervalMs; labelKey?: string; text?: string }[] = [
  { ms: 500, text: "0.5s" },
  { ms: 1000, text: "1s" },
  { ms: 2000, text: "2s" },
  { ms: 3000, text: "3s" },
  { ms: 5000, text: "5s" },
  { ms: 10000, text: "10s" },
  { ms: 0, labelKey: "settings.refreshPaused" },
];

export const APPEARANCE_MODES: AppearanceMode[] = ["system", "light", "dark"];

export interface ThemePreset {
  id: ThemePresetId;
  labelKey: string;
  preview: {
    light: { bg: string; card: string; primary: string };
    dark: { bg: string; card: string; primary: string };
  };
  theme: Theme | null;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "default",
    labelKey: "settings.themeDefault",
    preview: {
      light: { bg: "#FFFFFF", card: "#F4F4F5", primary: "#18181B" },
      dark: { bg: "#09090B", card: "#18181B", primary: "#FAFAFA" },
    },
    theme: null,
  },
  {
    id: "bitget",
    labelKey: "settings.themeBitget",
    preview: {
      light: { bg: "#F4FAFB", card: "#FFFFFF", primary: "#00A3B4" },
      dark: { bg: "#081014", card: "#0E1A20", primary: "#00D5E0" },
    },
    theme: {
      cssVars: {
        light: {
          background: "#F4FAFB",
          foreground: "#0B1F26",
          card: "#FFFFFF",
          "card-foreground": "#0B1F26",
          popover: "#FFFFFF",
          "popover-foreground": "#0B1F26",
          primary: "#00A3B4",
          "primary-foreground": "#FFFFFF",
          secondary: "#E3F2F5",
          "secondary-foreground": "#0F313B",
          muted: "#E8F4F6",
          "muted-foreground": "#4B6A75",
          accent: "#D7EEF2",
          "accent-foreground": "#0B1F26",
          border: "#CBE2E7",
          input: "#C2DCE2",
          ring: "#00A3B4",
        },
        dark: {
          background: "#081014",
          foreground: "#E6F4F7",
          card: "#0E1A20",
          "card-foreground": "#E6F4F7",
          popover: "#0E1A20",
          "popover-foreground": "#E6F4F7",
          primary: "#00D5E0",
          "primary-foreground": "#05191D",
          secondary: "#15262E",
          "secondary-foreground": "#D6EEF2",
          muted: "#122128",
          "muted-foreground": "#7FA0AC",
          accent: "#18303B",
          "accent-foreground": "#E6F4F7",
          border: "#1D3440",
          input: "#223C49",
          ring: "#00D5E0",
        },
      },
    },
  },
  {
    id: "ocean",
    labelKey: "settings.themeOcean",
    preview: {
      light: { bg: "#F5F8FC", card: "#FFFFFF", primary: "#2563EB" },
      dark: { bg: "#0A101D", card: "#111A2C", primary: "#3B82F6" },
    },
    theme: {
      cssVars: {
        light: {
          background: "#F5F8FC",
          foreground: "#0F172A",
          card: "#FFFFFF",
          "card-foreground": "#0F172A",
          popover: "#FFFFFF",
          "popover-foreground": "#0F172A",
          primary: "#2563EB",
          "primary-foreground": "#FFFFFF",
          secondary: "#E6EEF9",
          "secondary-foreground": "#1E293B",
          muted: "#EAF0F9",
          "muted-foreground": "#52627A",
          accent: "#DCE7F7",
          "accent-foreground": "#0F172A",
          border: "#CFDCEB",
          input: "#C5D5E8",
          ring: "#2563EB",
        },
        dark: {
          background: "#0A101D",
          foreground: "#E8EFFA",
          card: "#111A2C",
          "card-foreground": "#E8EFFA",
          popover: "#111A2C",
          "popover-foreground": "#E8EFFA",
          primary: "#3B82F6",
          "primary-foreground": "#FFFFFF",
          secondary: "#19253D",
          "secondary-foreground": "#D7E4F8",
          muted: "#152035",
          "muted-foreground": "#8498B8",
          accent: "#1F2F4D",
          "accent-foreground": "#E8EFFA",
          border: "#22324F",
          input: "#273A5C",
          ring: "#3B82F6",
        },
      },
    },
  },
  {
    id: "gold",
    labelKey: "settings.themeGold",
    preview: {
      light: { bg: "#FAF8F3", card: "#FFFFFF", primary: "#B4690E" },
      dark: { bg: "#12100C", card: "#1B1813", primary: "#E2A93B" },
    },
    theme: {
      cssVars: {
        light: {
          background: "#FAF8F3",
          foreground: "#231D14",
          card: "#FFFFFF",
          "card-foreground": "#231D14",
          popover: "#FFFFFF",
          "popover-foreground": "#231D14",
          primary: "#B4690E",
          "primary-foreground": "#FFFFFF",
          secondary: "#F0EAE0",
          "secondary-foreground": "#362C1E",
          muted: "#F3EFE6",
          "muted-foreground": "#736553",
          accent: "#EBE1D0",
          "accent-foreground": "#231D14",
          border: "#E0D6C5",
          input: "#D7CBB6",
          ring: "#B4690E",
        },
        dark: {
          background: "#12100C",
          foreground: "#F4EFE6",
          card: "#1B1813",
          "card-foreground": "#F4EFE6",
          popover: "#1B1813",
          "popover-foreground": "#F4EFE6",
          primary: "#E2A93B",
          "primary-foreground": "#1A1305",
          secondary: "#27221A",
          "secondary-foreground": "#EAE1D2",
          muted: "#211D16",
          "muted-foreground": "#A39580",
          accent: "#30291F",
          "accent-foreground": "#F4EFE6",
          border: "#332C21",
          input: "#3B3326",
          ring: "#E2A93B",
        },
      },
    },
  },
  {
    id: "emerald",
    labelKey: "settings.themeEmerald",
    preview: {
      light: { bg: "#F4FAF7", card: "#FFFFFF", primary: "#059669" },
      dark: { bg: "#09130F", card: "#101E18", primary: "#10B981" },
    },
    theme: {
      cssVars: {
        light: {
          background: "#F4FAF7",
          foreground: "#0D241C",
          card: "#FFFFFF",
          "card-foreground": "#0D241C",
          popover: "#FFFFFF",
          "popover-foreground": "#0D241C",
          primary: "#059669",
          "primary-foreground": "#FFFFFF",
          secondary: "#E3F3EC",
          "secondary-foreground": "#133A2C",
          muted: "#E8F5EF",
          "muted-foreground": "#4D7063",
          accent: "#D6EFE4",
          "accent-foreground": "#0D241C",
          border: "#C9E3D7",
          input: "#BEDCD0",
          ring: "#059669",
        },
        dark: {
          background: "#09130F",
          foreground: "#E6F5EE",
          card: "#101E18",
          "card-foreground": "#E6F5EE",
          popover: "#101E18",
          "popover-foreground": "#E6F5EE",
          primary: "#10B981",
          "primary-foreground": "#041A12",
          secondary: "#162A22",
          "secondary-foreground": "#D4EFE3",
          muted: "#13241D",
          "muted-foreground": "#7FA696",
          accent: "#1B342A",
          "accent-foreground": "#E6F5EE",
          border: "#203B30",
          input: "#264639",
          ring: "#10B981",
        },
      },
    },
  },
];

const STORAGE_KEY = "appSettings";

const VALID_INTERVALS = new Set<number>(REFRESH_INTERVAL_OPTIONS.map((o) => o.ms));
const VALID_THEMES = new Set<string>(THEME_PRESETS.map((t) => t.id));
const VALID_APPEARANCES = new Set<string>(APPEARANCE_MODES);

export function countVisiblePanels(panels: MarketPanels): number {
  return (panels.list ? 1 : 0) + (panels.chart ? 1 : 0) + (panels.order ? 1 : 0) + (panels.positions ? 1 : 0);
}

export function isDefaultPanels(panels: MarketPanels): boolean {
  return panels.list && panels.chart && panels.order && panels.positions;
}

function parseSettings(raw: string | null): Partial<AppSettingsData> | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return null;
    const out: Partial<AppSettingsData> = {};
    if (typeof data.confirmOrder === "boolean") out.confirmOrder = data.confirmOrder;
    if (typeof data.confirmCancel === "boolean") out.confirmCancel = data.confirmCancel;
    if (typeof data.confirmClose === "boolean") out.confirmClose = data.confirmClose;
    if (typeof data.confirmProtection === "boolean") out.confirmProtection = data.confirmProtection;
    if (typeof data.quoteRefreshMs === "number" && VALID_INTERVALS.has(data.quoteRefreshMs)) {
      out.quoteRefreshMs = data.quoteRefreshMs as RefreshIntervalMs;
    }
    if (data.panels && typeof data.panels === "object") {
      const candidate: MarketPanels = {
        list: typeof data.panels.list === "boolean" ? data.panels.list : true,
        chart: typeof data.panels.chart === "boolean" ? data.panels.chart : true,
        order: typeof data.panels.order === "boolean" ? data.panels.order : true,
        positions: typeof data.panels.positions === "boolean" ? data.panels.positions : true,
      };
      if (countVisiblePanels(candidate) > 0) {
        out.panels = candidate;
      }
    }
    if (typeof data.theme === "string" && VALID_THEMES.has(data.theme)) {
      out.theme = data.theme as ThemePresetId;
    }
    if (typeof data.appearance === "string" && VALID_APPEARANCES.has(data.appearance)) {
      out.appearance = data.appearance as AppearanceMode;
    }
    return out;
  } catch {
    return null;
  }
}

function applyThemePreset(id: ThemePresetId) {
  const preset = THEME_PRESETS.find((t) => t.id === id) ?? THEME_PRESETS[0];
  try {
    setTheme(preset.theme);
  } catch {
    setTheme(null);
  }
}

export interface AppSettings {
  confirmOrder: () => boolean;
  confirmCancel: () => boolean;
  confirmClose: () => boolean;
  confirmProtection: () => boolean;
  quoteRefreshMs: () => RefreshIntervalMs;
  panels: () => MarketPanels;
  theme: () => ThemePresetId;
  appearance: () => AppearanceMode;
  setConfirmOrder: (value: boolean) => void;
  setConfirmCancel: (value: boolean) => void;
  setConfirmClose: (value: boolean) => void;
  setConfirmProtection: (value: boolean) => void;
  setQuoteRefreshMs: (ms: RefreshIntervalMs) => void;
  setPanelVisible: (key: MarketPanelKey, visible: boolean) => void;
  resetPanels: () => void;
  setThemePreset: (id: ThemePresetId) => void;
  setAppearance: (mode: AppearanceMode) => void;
  load: () => Promise<void>;
}

export function createAppSettings(): AppSettings {
  const confirmOrder = signal<boolean>(DEFAULT_SETTINGS.confirmOrder);
  const confirmCancel = signal<boolean>(DEFAULT_SETTINGS.confirmCancel);
  const confirmClose = signal<boolean>(DEFAULT_SETTINGS.confirmClose);
  const confirmProtection = signal<boolean>(DEFAULT_SETTINGS.confirmProtection);
  const quoteRefreshMs = signal<RefreshIntervalMs>(DEFAULT_SETTINGS.quoteRefreshMs);
  const panels = signal<MarketPanels>({ ...DEFAULT_PANELS });
  const theme = signal<ThemePresetId>(DEFAULT_SETTINGS.theme);
  const appearance = signal<AppearanceMode>(DEFAULT_SETTINGS.appearance);

  function snapshot(): AppSettingsData {
    return {
      confirmOrder: confirmOrder(),
      confirmCancel: confirmCancel(),
      confirmClose: confirmClose(),
      confirmProtection: confirmProtection(),
      quoteRefreshMs: quoteRefreshMs(),
      panels: panels(),
      theme: theme(),
      appearance: appearance(),
    };
  }

  function persist() {
    void Storage.setItem(STORAGE_KEY, JSON.stringify(snapshot())).catch(() => {
      // Ignore storage write failures in restricted environments.
    });
  }

  return {
    confirmOrder,
    confirmCancel,
    confirmClose,
    confirmProtection,
    quoteRefreshMs,
    panels,
    theme,
    appearance,

    setConfirmOrder(value) {
      confirmOrder.set(value);
      persist();
    },

    setConfirmCancel(value) {
      confirmCancel.set(value);
      persist();
    },

    setConfirmClose(value) {
      confirmClose.set(value);
      persist();
    },

    setConfirmProtection(value) {
      confirmProtection.set(value);
      persist();
    },

    setQuoteRefreshMs(ms) {
      if (!VALID_INTERVALS.has(ms)) return;
      quoteRefreshMs.set(ms);
      persist();
    },

    setPanelVisible(key, visible) {
      const current = panels();
      if (current[key] === visible) return;
      const next = { ...current, [key]: visible };
      if (countVisiblePanels(next) === 0) return;
      panels.set(next);
      persist();
    },

    resetPanels() {
      panels.set({ ...DEFAULT_PANELS });
      persist();
    },

    setThemePreset(id) {
      if (!VALID_THEMES.has(id)) return;
      theme.set(id);
      applyThemePreset(id);
      persist();
    },

    setAppearance(mode) {
      if (!VALID_APPEARANCES.has(mode)) return;
      appearance.set(mode);
      setColorScheme(mode);
      persist();
    },

    async load() {
      const raw = await Storage.getItem(STORAGE_KEY).catch(() => null);
      const parsed = parseSettings(raw);
      if (!parsed) return;
      batch(() => {
        if (parsed.confirmOrder !== undefined) confirmOrder.set(parsed.confirmOrder);
        if (parsed.confirmCancel !== undefined) confirmCancel.set(parsed.confirmCancel);
        if (parsed.confirmClose !== undefined) confirmClose.set(parsed.confirmClose);
        if (parsed.confirmProtection !== undefined) confirmProtection.set(parsed.confirmProtection);
        if (parsed.quoteRefreshMs !== undefined) quoteRefreshMs.set(parsed.quoteRefreshMs);
        if (parsed.panels !== undefined) panels.set(parsed.panels);
        if (parsed.theme !== undefined) theme.set(parsed.theme);
        if (parsed.appearance !== undefined) appearance.set(parsed.appearance);
      });
      if (parsed.theme && parsed.theme !== "default") {
        applyThemePreset(parsed.theme);
      }
      if (parsed.appearance && parsed.appearance !== "system") {
        setColorScheme(parsed.appearance);
      }
    },
  };
}
