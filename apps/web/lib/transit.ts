import type { TransitLine, TransitNetwork, TransitOperator, TransitStop, TransitTimes } from "@puls/shared";
import { addDays } from "@puls/shared";
import { plain } from "./stateroads";

/** The fourth network: `r=J`, with an operator (`b=zet`), one of its stops (`b=zet.s.131`) or lines (`b=zet.l.6`). */
export const TRANSIT = "J";
export const isTransit = (road: string | null) => road === TRANSIT;

export type TransitChoice = { op: string | null; stop: string | null; line: string | null };
export function readChoice(site: string | null): TransitChoice {
  const [, op = null, kind = null, id = null] = /^([a-z]+)(?:\.([sl])\.(.+))?$/.exec(site ?? "") ?? [];
  return { op, stop: kind === "s" ? id : null, line: kind === "l" ? id : null };
}
export const stopRef = (op: string, s: Pick<TransitStop, "id">) => `${op}.s.${s.id}`;
/** Numbers of lines outlive their place in the file; the railway has names only. */
export const lineRef = (op: string, l: Pick<TransitLine, "no" | "name">) => `${op}.l.${plain(l.no || l.name).replace(/[^a-z0-9]+/g, "-")}`;

export const current = (o: Pick<TransitOperator, "validTo">, today: string) => o.validTo !== null && o.validTo >= today;

export type Departure = { line: TransitLine; head: string; /** Minutes after today's midnight. */ next: number[] };

/** The next departures of each line and direction, soonest first; yesterday's last runs count until they are over. */
export function nextDepartures(net: TransitNetwork, times: TransitTimes | null, stop: string, today: string, minute: number, each = 3): Departure[] {
  const rows = times?.stops[stop] ?? [];
  const on = (d: string) => new Set(net.days[d] ?? []);
  const parts = [
    { services: on(addDays(today, -1)), shift: -1440 },
    { services: on(today), shift: 0 },
    { services: on(addDays(today, 1)), shift: 1440 },
  ];
  const out = new Map<string, Departure>();
  for (const { services, shift } of parts)
    for (const r of rows) {
      const line = net.lines[r.l];
      if (!services.has(r.s) || !line) continue;
      const key = `${r.l}|${r.h}`;
      const d = out.get(key) ?? out.set(key, { line, head: r.h, next: [] }).get(key)!;
      d.next.push(...r.t.map((t) => t + shift).filter((t) => t >= minute && t < minute + 1440));
    }
  return [...out.values()]
    .map((d) => ({ ...d, next: [...new Set(d.next)].sort((a, b) => a - b).slice(0, each) }))
    .filter((d) => d.next.length)
    .sort((a, b) => a.next[0]! - b.next[0]!);
}

export const clock = (minute: number) => ((m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`)(((minute % 1440) + 1440) % 1440);

const starts = (name: string, q: string) => plain(name).startsWith(q) || plain(name).split(/[\s.,\-/]+/).some((w) => w.startsWith(q));
export function findTransit(net: TransitNetwork, query: string): { lines: TransitLine[]; stops: TransitStop[] } {
  const q = plain(query).trim();
  if (!q) return { lines: net.lines, stops: [] };
  return { lines: net.lines.filter((l) => plain(l.no).startsWith(q) || starts(l.name, q)), stops: net.stops.filter((s) => starts(s.name, q)).sort((a, b) => b.lines.length - a.lines.length).slice(0, 12) };
}
