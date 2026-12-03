/**
 * Утилиты для управления стилем панели управления («Стиль плеера») в L-MPV:
 * - "capsule": Парящая панель с группами кнопок, отдельным таймлайном и временем.
 * - "modern": Единая парящая капсула со встроенным таймлайном (ранее "floating").
 * - "docked": Классический стиль во всю ширину окна внизу без зазоров.
 * - "cinema": No panel at all. The controls sit on the picture over a soft
 *   scrim, with a thin scrub line and round ghost buttons. Aura's default.
 */

import { getPlayerTheme, readGlassLayout, writeGlassLayout, type PlayerTheme } from "./liquidGlass/preferences";

export type ControlBarStyle = "capsule" | "modern" | "docked" | "cinema";

/** Styles that share the classic layout family (everything except the capsule). */
export type ClassicControlBarStyle = Exclude<ControlBarStyle, "capsule">;

export const CONTROL_BAR_STYLE_STORAGE_KEY = "l-mpv-control-bar-style";
export const DEFAULT_CONTROL_BAR_STYLE: ControlBarStyle = "cinema";
/** Liquid Glass has no cinema layout: its shader surfaces need a panel to sit on. */
export const DEFAULT_GLASS_CONTROL_BAR_STYLE: ControlBarStyle = "modern";

export interface ControlBarStyleOption {
  id: ControlBarStyle;
  label: string;
  desc: string;
  badge: string;
}

export const CONTROL_BAR_STYLE_OPTIONS: ControlBarStyleOption[] = [
  {
    id: "capsule",
    label: "Капсула",
    desc: "Парящая панель с группами кнопок, отдельным таймлайном и временем",
    badge: "Новинка",
  },
  {
    id: "modern",
    label: "Модерн",
    desc: "Единая парящая капсула со встроенным таймлайном",
    badge: "Современный",
  },
  {
    id: "docked",
    label: "Классический",
    desc: "Сплошная панель во всю ширину окна без зазоров",
    badge: "Классический",
  },
  {
    id: "cinema",
    label: "Кино",
    desc: "Элементы управления прямо на изображении, без панели",
    badge: "Aura",
  },
];

/**
 * Чтение сохранённого стиля панели управления из localStorage с валидацией
 * и автоматической миграцией устаревшего значения "floating" -> "modern".
 */
export function getSavedControlBarStyle(theme: PlayerTheme = getPlayerTheme()): ControlBarStyle {
  try {
    const saved = theme === "glass" ? readGlassLayout() : localStorage.getItem(CONTROL_BAR_STYLE_STORAGE_KEY);
    if (saved === "floating" || saved === "modern") {
      return "modern";
    }
    if (saved === "capsule" || saved === "docked") {
      return saved;
    }
    if (saved === "cinema" && theme !== "glass") {
      return saved;
    }
  } catch (e) {
    console.error("Ошибка чтения стиля плеера из localStorage:", e);
  }
  return theme === "glass" ? DEFAULT_GLASS_CONTROL_BAR_STYLE : DEFAULT_CONTROL_BAR_STYLE;
}

/**
 * Сохранение стиля панели управления в localStorage и отправка глобального события.
 */
export function saveControlBarStyle(style: ControlBarStyle | "floating", theme: PlayerTheme = getPlayerTheme()): void {
  try {
    const normalizedStyle: ControlBarStyle = style === "floating" ? "modern" : style;
    if (theme === "glass") {
      writeGlassLayout(normalizedStyle === "cinema" ? DEFAULT_GLASS_CONTROL_BAR_STYLE : normalizedStyle);
    } else {
      localStorage.setItem(CONTROL_BAR_STYLE_STORAGE_KEY, normalizedStyle);
    }
  } catch (e) {
    console.error("Ошибка сохранения стиля плеера в localStorage:", e);
  }
  window.dispatchEvent(new Event("l-mpv-settings-changed"));
}
