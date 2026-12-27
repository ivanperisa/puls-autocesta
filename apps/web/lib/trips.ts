import { useSyncExternalStore } from "react";

/** Trips a person keeps, by place name. They stay on the device. */
export type SavedTrip = { od: string; do: string };

const KEY = "trips";
const MAX = 8;
const NONE: SavedTrip[] = [];
let cache: { raw: string | null; trips: SavedTrip[] } = { raw: null, trips: NONE };

export function parseTrips(raw: string | null): SavedTrip[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is SavedTrip => typeof x?.od === "string" && typeof x?.do === "string").slice(0, MAX) : NONE;
  } catch {
    return NONE;
  }
}

function read(): SavedTrip[] {
  const raw = localStorage.getItem(KEY);
  if (raw !== cache.raw) cache = { raw, trips: parseTrips(raw) };
  return cache.trips;
}

const subscribe = (f: () => void) => {
  addEventListener("puls-trips", f);
  addEventListener("storage", f);
  return () => {
    removeEventListener("puls-trips", f);
    removeEventListener("storage", f);
  };
};

export const sameTrip = (a: SavedTrip, b: SavedTrip) => a.od === b.od && a.do === b.do;
export const useTrips = () => useSyncExternalStore(subscribe, read, () => NONE);

/** Keeps the trip, newest first, or lets it go. */
export function toggleTrip(trip: SavedTrip) {
  const now = read();
  const rest = now.filter((x) => !sameTrip(x, trip));
  localStorage.setItem(KEY, JSON.stringify(rest.length < now.length ? rest : [trip, ...rest].slice(0, MAX)));
  dispatchEvent(new Event("puls-trips"));
}
