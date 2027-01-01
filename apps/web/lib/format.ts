import { TIME_ZONE } from "@puls/shared";
import type { Lang } from "./i18n";

const loc = (lang: Lang) => (lang === "en" ? "en-GB" : "hr-HR");

export function num(v: number | null | undefined, lang: Lang, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  return v.toLocaleString(loc(lang), { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function pct(v: number | null | undefined, lang: Lang, signed = false): string {
  if (v === null || v === undefined) return "–";
  const s = (v * 100).toLocaleString(loc(lang), { maximumFractionDigits: 0 });
  return `${signed && v > 0 ? "+" : ""}${s} %`;
}

export function minutes(seconds: number | null | undefined, lang: Lang): string {
  if (seconds === null || seconds === undefined) return "–";
  const m = seconds / 60;
  return `${m.toLocaleString(loc(lang), { maximumFractionDigits: m < 10 ? 1 : 0 })} min`;
}

/** "3 h 25 min" for whole trips. */
export function duration(seconds: number, lang: Lang): string {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${num(m, lang)} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export const eur = (v: number, lang: Lang) => v.toLocaleString(loc(lang), { style: "currency", currency: "EUR" });

/** Estimated sums: three digits are as exact as they get. */
export const euros = (v: number, lang: Lang) => v.toLocaleString(loc(lang), { style: "currency", currency: "EUR", maximumFractionDigits: 0, maximumSignificantDigits: 3 });

export function time(iso: string | null | undefined, lang: Lang, withDate = false): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleString(loc(lang), {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    ...(withDate ? { day: "numeric", month: "numeric" } : {}),
  });
}

/** "24. 12." where there is no room for more. */
export const dayMonth = (iso: string, lang: Lang) => new Date(iso).toLocaleDateString(loc(lang), { timeZone: TIME_ZONE, day: "numeric", month: "numeric" });

export function date(d: string | null | undefined, lang: Lang, weekday = false): string {
  if (!d) return "–";
  return new Date(`${d}T12:00:00Z`).toLocaleDateString(loc(lang), {
    timeZone: "UTC",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    ...(weekday ? { weekday: "short" } : {}),
  });
}

export function ago(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return "–";
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(loc(lang), { numeric: "auto" });
  if (Math.abs(min) < 60) return rtf.format(-min, "minute");
  const h = Math.round(min / 60);
  if (Math.abs(h) < 48) return rtf.format(-h, "hour");
  return rtf.format(-Math.round(h / 24), "day");
}

export function arrow(direction: "increasing" | "decreasing"): string {
  return direction === "increasing" ? "→" : "←";
}
