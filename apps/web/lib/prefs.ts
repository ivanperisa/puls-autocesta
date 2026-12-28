import { useSyncExternalStore } from "react";
import { TOLL_CLASSES, type TollClass } from "@puls/shared";

/** ENC discounts from hac.hr/hr/cestarina/enc: 21.74 % all year, 33.48 % for the seasonal model from 1 November to 31 March. */
export type Enc = "none" | "enc" | "season";
/** What a person drives. Stays on the device and is used on the map and on the toll page alike. */
export type Prefs = { cls: TollClass; enc: Enc; /** l/100 km, null: the usual value for the class */ litres: number | null; /** EUR per litre */ fuel: number; people: number; back: boolean };

export const USUAL_LITRES: Record<TollClass, number> = { IA: 5, I: 6.5, II: 9.5, III: 18, IV: 30 };
export const DEFAULTS: Prefs = { cls: "I", enc: "none", litres: null, fuel: 1.5, people: 1, back: false };
const KEY = "vehicle";

const within = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && v >= lo && v <= hi;

export function parsePrefs(raw: string | null): Prefs {
  let v: Record<string, unknown> = {};
  try {
    v = (JSON.parse(raw ?? "{}") as Record<string, unknown> | null) ?? {};
  } catch {
    // Unreadable: the defaults apply.
  }
  return {
    cls: TOLL_CLASSES.includes(v.cls as TollClass) ? (v.cls as TollClass) : DEFAULTS.cls,
    enc: v.enc === "enc" || v.enc === "season" ? v.enc : "none",
    litres: within(v.litres, 0, 99) ? v.litres : null,
    fuel: within(v.fuel, 0, 9) ? v.fuel : DEFAULTS.fuel,
    people: within(v.people, 1, 9) ? Math.round(v.people) : 1,
    back: v.back === true,
  };
}

let cache: { raw: string | null; prefs: Prefs } = { raw: null, prefs: DEFAULTS };
function read(): Prefs {
  const raw = localStorage.getItem(KEY);
  if (raw !== cache.raw) cache = { raw, prefs: parsePrefs(raw) };
  return cache.prefs;
}
const subscribe = (f: () => void) => {
  addEventListener("puls-prefs", f);
  addEventListener("storage", f);
  return () => {
    removeEventListener("puls-prefs", f);
    removeEventListener("storage", f);
  };
};
export const usePrefs = () => useSyncExternalStore(subscribe, read, () => DEFAULTS);
export function setPrefs(p: Partial<Prefs>) {
  localStorage.setItem(KEY, JSON.stringify({ ...read(), ...p }));
  dispatchEvent(new Event("puls-prefs"));
}

/** Share of the price that is taken off, by local month (1–12). */
export function encOff(enc: Enc, month: number): number {
  if (enc === "none") return 0;
  return enc === "season" && (month >= 11 || month <= 3) ? 0.3348 : 0.2174;
}
