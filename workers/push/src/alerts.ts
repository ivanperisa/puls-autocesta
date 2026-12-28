import type { PublicEvent } from "@puls/shared/public";
import { eventKind } from "@puls/shared/events";
import { localParts } from "@puls/shared/time";

/** `legs`: segment and HAC's travel-time section, in driving order. */
export type AlertTrip = { name: string; url: string; legs: [segment: string, section: string | null][] };
export type Subscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
  lang: "hr" | "en";
  trips: AlertTrip[];
  /** What was already told; null until the first look, which stays silent. */
  told: { events: string[]; late: Record<string, string> } | null;
};
export type Message = { title: string; body: string; url: string; tag: string };

const HOST = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
const B64 = /^[A-Za-z0-9_-]+$/;
const ID = /^[a-z0-9-]{1,120}$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Checks what a browser sent. Only the push services of the browsers are called, never other addresses. */
export function readSubscription(v: unknown): Omit<Subscription, "told"> | null {
  if (!isObject(v) || typeof v.endpoint !== "string" || v.endpoint.length > 1000) return null;
  let url: URL;
  try {
    url = new URL(v.endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || !HOST.test(url.hostname)) return null;
  const { p256dh, auth } = v;
  if (typeof p256dh !== "string" || !B64.test(p256dh) || p256dh.length !== 87 || typeof auth !== "string" || !B64.test(auth) || auth.length !== 22) return null;
  if (!Array.isArray(v.trips) || v.trips.length > 8) return null;
  const trips: AlertTrip[] = [];
  for (const t of v.trips as unknown[]) {
    if (!isObject(t) || typeof t.name !== "string" || t.name.length > 120 || typeof t.url !== "string" || !/^\/\?/.test(t.url) || t.url.length > 300 || !Array.isArray(t.legs) || t.legs.length > 150) return null;
    const legs = t.legs as unknown[];
    if (!legs.every((l): l is [string, string | null] => Array.isArray(l) && l.length === 2 && typeof l[0] === "string" && ID.test(l[0]) && (l[1] === null || (typeof l[1] === "string" && /^\d{1,12}$/.test(l[1]))))) return null;
    trips.push({ name: t.name, url: t.url, legs });
  }
  return { endpoint: v.endpoint, p256dh, auth, lang: v.lang === "en" ? "en" : "hr", trips };
}

export type Delay = { s: number; expected: number };
/** Current and usual travel time by section. The file is regular, and a full XML parser would eat the CPU limit. */
export function readTravel(xml: string, now: number): Map<string, Delay> {
  const out = new Map<string, Delay>();
  for (const part of xml.split("<elaboratedData>").slice(1)) {
    const id = /<predefinedLocationReference[^>]*\bid="(\d+)"/.exec(part)?.[1];
    const at = /<measurementOrCalculationTime>([^<]+)</.exec(part)?.[1];
    const s = Number(/<travelTime><duration>([\d.]+)</.exec(part)?.[1]);
    const expected = Number(/<normallyExpectedTravelTime><duration>([\d.]+)</.exec(part)?.[1]);
    if (id && at && s > 0 && expected > 0 && now - Date.parse(at) <= 30 * 60_000) out.set(id, { s, expected });
  }
  return out;
}

const LATE_S = 10 * 60;
/** The delay must melt to this before a new one is told, or half a day has to pass. */
const OVER_S = 4 * 60;
const AGAIN_MS = 6 * 3600_000;
const QUIET = { from: 22, to: 6 };
export const quiet = (now: Date) => ((h) => h >= QUIET.from || h < QUIET.to)(localParts(now).hour);

const TEXT = {
  hr: { accident: "Nesreća", closure: "Zatvorena cesta", late: (m: number) => `Zastoj: ${m} min dulje nego inače`, on: (r: string) => (r ? `na ${r}` : "") },
  en: { accident: "Accident", closure: "Road closed", late: (m: number) => `Delay: ${m} min longer than usual`, on: (r: string) => (r ? `on the ${r}` : "") },
};
const short = (s: string) => (s.length > 160 ? `${s.slice(0, 157)}…` : s);

/** News for one subscriber, and what to remember. */
export function news(sub: Subscription, events: readonly PublicEvent[], travel: ReadonlyMap<string, Delay>, now: Date): { messages: Message[]; told: NonNullable<Subscription["told"]> } {
  const t = TEXT[sub.lang];
  const known = new Set(sub.told?.events ?? []);
  const late: Record<string, string> = {};
  const messages: Message[] = [];
  const open = events.filter((e) => e.endedAtUtc === null && Date.parse(e.startedAtUtc) <= now.getTime() && (e.type === "accident" || eventKind(e) === "closure"));
  const here = new Set<string>();
  for (const trip of sub.trips) {
    const on = new Set(trip.legs.map(([id]) => id));
    for (const e of open) {
      if (!e.segmentIds.some((id) => on.has(id)) || here.has(e.id)) continue;
      here.add(e.id);
      if (sub.told && !known.has(e.id)) messages.push({ title: `${t[e.type === "accident" ? "accident" : "closure"]} ${t.on(e.road ?? "")}`.trim(), body: short([trip.name, (sub.lang === "en" ? e.description.en : null) ?? e.description.hr].filter(Boolean).join(": ")), url: trip.url, tag: e.id });
    }
    const delay = trip.legs.reduce((sum, [, section]) => ((d) => sum + (d ? Math.max(0, d.s - d.expected) : 0))(section ? travel.get(section) : undefined), 0);
    const before = sub.told?.late[trip.name];
    const recent = before !== undefined && now.getTime() - Date.parse(before) < AGAIN_MS;
    if (delay >= LATE_S && !recent) {
      late[trip.name] = now.toISOString();
      if (sub.told) messages.push({ title: t.late(Math.round(delay / 60)), body: trip.name, url: trip.url, tag: `late-${trip.name}` });
    } else if (before !== undefined && recent && delay > OVER_S) late[trip.name] = before;
  }
  return { messages, told: { events: [...here], late } };
}
