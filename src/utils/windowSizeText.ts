/** Wording for the window size setting, in both interface languages. */
import { getEffectiveLocale } from "../i18n";
import type { WindowSizeMode } from "./windowMemory";

export interface WindowSizeText {
  section: string;
  title: string;
  hint: Record<WindowSizeMode, string>;
  mode: Record<WindowSizeMode, string>;
  reset: string;
}

const TEXT: Record<"en" | "ru", WindowSizeText> = {
  en: {
    section: "Window",
    title: "Window size",
    hint: {
      remember: "The window stays the size and place you give it, also after a restart. A video of another shape gets black bars.",
      fit: "Each video resizes the window to its own shape, and dragging an edge keeps that shape.",
    },
    mode: { remember: "Keep my size", fit: "Fit each video" },
    reset: "Reset",
  },
  ru: {
    section: "Окно",
    title: "Размер окна",
    hint: {
      remember: "Окно остаётся того размера и там, где вы его оставили, в том числе после перезапуска. Видео другой формы получает чёрные полосы.",
      fit: "Каждое видео подгоняет окно под свою форму, а при растягивании за край форма сохраняется.",
    },
    mode: { remember: "Мой размер", fit: "Под видео" },
    reset: "Сбросить",
  },
};

export function windowSizeText(): WindowSizeText {
  return TEXT[getEffectiveLocale() === "ru" ? "ru" : "en"];
}
