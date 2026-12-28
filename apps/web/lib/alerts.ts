import { useSyncExternalStore } from "react";
import type { Segment } from "./data";
import type { SavedTrip } from "./trips";

/** Trips this device wants to hear about, as the push Worker takes them. */
type AlertTrip = { name: string; url: string; legs: [string, string | null][] };
const KEY = "alerts";
const nameOf = (t: SavedTrip) => `${t.od} – ${t.do}`;

function read(): AlertTrip[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? (v as AlertTrip[]) : [];
  } catch {
    return [];
  }
}
const subscribe = (f: () => void) => {
  addEventListener("puls-alerts", f);
  return () => removeEventListener("puls-alerts", f);
};
export const useAlert = (t: SavedTrip) => useSyncExternalStore(subscribe, () => read().some((a) => a.name === nameOf(t)), () => false);

export type AlertSupport = "yes" | "home" | "no";
export function alertSupport(): AlertSupport {
  if ("PushManager" in window && "serviceWorker" in navigator && "Notification" in window) return "yes";
  // iPhones know notifications only in pages kept on the home screen.
  return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "home" : "no";
}

async function tell(trips: AlertTrip[], lang: string): Promise<void> {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    if (!trips.length) return;
    const { key } = (await (await fetch("/push/key")).json()) as { key: string };
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  }
  const { endpoint, keys } = sub.toJSON();
  const res = await fetch("/push/trips", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint, p256dh: keys?.p256dh, auth: keys?.auth, lang, trips }) });
  if (!res.ok) throw new Error(`push ${res.status}`);
  if (!trips.length) await sub.unsubscribe();
}

export type AlertResult = "ok" | "denied" | "failed";
/** Switches the alerts for one trip. Asks for permission, so call it from a tap. */
export async function setAlert(trip: SavedTrip, legs: readonly Segment[] | null, lang: string): Promise<AlertResult> {
  const rest = read().filter((a) => a.name !== nameOf(trip));
  if (legs && (await Notification.requestPermission()) !== "granted") return "denied";
  const url = `/?od=${encodeURIComponent(trip.od)}&do=${encodeURIComponent(trip.do)}`;
  const next = legs ? [{ name: nameOf(trip), url, legs: legs.map((s): [string, string | null] => [s.id, s.properties.hacLocationId || null]) }, ...rest].slice(0, 8) : rest;
  try {
    await tell(next, lang);
  } catch {
    return "failed";
  }
  localStorage.setItem(KEY, JSON.stringify(next));
  dispatchEvent(new Event("puls-alerts"));
  return "ok";
}
