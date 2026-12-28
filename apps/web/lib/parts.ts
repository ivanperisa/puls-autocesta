import { useSyncExternalStore } from "react";

/** Parts of the app a person can switch off. Motorways and the map always stay. */
export const PARTS = ["state", "ferries", "transit", "stats", "tolls"] as const;
export type Part = (typeof PARTS)[number];
export type Parts = Record<Part, boolean>;
const ALL: Parts = { state: true, ferries: true, transit: true, stats: true, tolls: true };
const KEY = "parts-off";

export function parseParts(raw: string | null): Parts {
  const off = new Set((raw ?? "").split(","));
  return Object.fromEntries(PARTS.map((p) => [p, !off.has(p)])) as Parts;
}
let cache: { raw: string | null; parts: Parts } = { raw: null, parts: ALL };
function read(): Parts {
  const raw = localStorage.getItem(KEY);
  if (raw !== cache.raw) cache = { raw, parts: parseParts(raw) };
  return cache.parts;
}
const subscribe = (f: () => void) => {
  addEventListener("puls-parts", f);
  addEventListener("storage", f);
  return () => {
    removeEventListener("puls-parts", f);
    removeEventListener("storage", f);
  };
};
export const useParts = () => useSyncExternalStore(subscribe, read, () => ALL);
export function setPart(part: Part, on: boolean) {
  const now = { ...read(), [part]: on };
  localStorage.setItem(KEY, PARTS.filter((p) => !now[p]).join(","));
  dispatchEvent(new Event("puls-parts"));
}
