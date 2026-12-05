/** Wording for Elastic time, in both interface languages. */
import { getEffectiveLocale } from "../i18n";

interface ElasticText {
  name: string;
  tip: string;
  on: string;
  off: string;
  reading: string;
  saves: (time: string, topSpeed: string) => string;
  nothingQuiet: string;
  unavailable: string;
  topSpeed: (topSpeed: string) => string;
  minutes: (count: number) => string;
  seconds: (count: number) => string;
}

const TEXT: Record<"en" | "ru", ElasticText> = {
  en: {
    name: "Elastic time",
    tip: "Elastic time: quiet stretches play faster.\nRight click: top speed",
    on: "Elastic time: on",
    off: "Elastic time: off",
    reading: "Elastic time: reading the audio",
    saves: (time, topSpeed) => `Elastic time: saves ${time} at up to ${topSpeed}`,
    nothingQuiet: "Elastic time: no quiet stretches here",
    unavailable: "Elastic time: not available for this source",
    topSpeed: (topSpeed) => `Elastic time: up to ${topSpeed}`,
    minutes: (count) => `${count} min`,
    seconds: (count) => `${count} s`,
  },
  ru: {
    name: "Эластичное время",
    tip: "Эластичное время: тишина идёт быстрее.\nПКМ: максимальная скорость",
    on: "Эластичное время: включено",
    off: "Эластичное время: выключено",
    reading: "Эластичное время: анализ звука",
    saves: (time, topSpeed) => `Эластичное время: экономит ${time} при скорости до ${topSpeed}`,
    nothingQuiet: "Эластичное время: тихих участков нет",
    unavailable: "Эластичное время: недоступно для этого источника",
    topSpeed: (topSpeed) => `Эластичное время: до ${topSpeed}`,
    minutes: (count) => `${count} мин`,
    seconds: (count) => `${count} с`,
  },
};

export function elasticText(): ElasticText {
  return TEXT[getEffectiveLocale() === "ru" ? "ru" : "en"];
}

/** 2 becomes "2x", 1.5 becomes "1.5x". */
export function formatElasticFactor(factor: number): string {
  return `${Math.round(factor * 100) / 100}x`;
}

/** Saved time in words: minutes from one minute up, seconds below. */
export function formatSavedTime(seconds: number): string {
  const text = elasticText();
  return seconds >= 60 ? text.minutes(Math.round(seconds / 60)) : text.seconds(Math.round(seconds));
}
