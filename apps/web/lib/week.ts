import type { DayFile } from "@puls/shared";
import { localParts } from "@puls/shared";
import type { Segment } from "./data";

export type Jam = { id: string; date: string; from: number; to: number; slowest: number; lostH: number };
export type Week = { days: { date: string; km: number }[]; jams: Jam[] };

/** Below this share of a stretch's own usual speed traffic is held up; and never when it still drives fast. */
const SLOW_SHARE = 0.75;
const SLOW_KMH = 85;
/** Few vehicles at night make the mean speed jump. */
const MIN_VPH = 150;
/** A stretch needs most of the week before its usual speed means anything. */
const MIN_HOURS = 48;
/** Less than this, by all vehicles together, is not worth a line. */
const MIN_LOST_H = 10;

const median = (v: number[]) => ((s) => s[Math.floor(s.length / 2)]!)([...v].sort((a, b) => a - b));

/** The worst jams of a few days, by the hours all vehicles together lost in them, and how much was driven each day. */
export function weekOf(days: readonly DayFile[], segments: readonly Segment[], top = 6): Week {
  const jams: Jam[] = [];
  for (const { id, properties: p } of segments) {
    const speeds = days.flatMap((d) => (d.speed[id] ?? []).flatMap((v) => v ?? []));
    if (speeds.length < MIN_HOURS) continue;
    const usual = median(speeds);
    for (const d of days) {
      let run: Jam | null = null;
      d.hoursUtc.forEach((h, i) => {
        const speed = d.speed[id]?.[i];
        const vph = d.vph[id]?.[i];
        const slow = typeof speed === "number" && speed > 0 && typeof vph === "number" && vph >= MIN_VPH && speed < SLOW_KMH && speed < usual * SLOW_SHARE;
        if (!slow) return void (run = null);
        const hour = localParts(h).hour;
        if (!run) jams.push((run = { id, date: d.date, from: hour, to: hour + 1, slowest: speed, lostH: 0 }));
        run.to = hour + 1;
        run.slowest = Math.min(run.slowest, speed);
        run.lostH += vph * p.lengthKm * (1 / speed - 1 / usual);
      });
    }
  }
  // One queue reaches over several stretches; the worst one stands for it.
  const road = new Map(segments.map((s) => [s.id, s.properties.road]));
  const out: Jam[] = [];
  for (const j of jams.sort((a, b) => b.lostH - a.lostH)) {
    if (out.length === top || j.lostH < MIN_LOST_H) break;
    if (!out.some((x) => x.date === j.date && road.get(x.id) === road.get(j.id) && x.from < j.to && j.from < x.to)) out.push(j);
  }
  return {
    jams: out,
    days: days.map((d) => ({ date: d.date, km: segments.reduce((sum, s) => sum + (d.vph[s.id] ?? []).reduce<number>((a, v) => a + (v ?? 0), 0) * s.properties.lengthKm, 0) })),
  };
}
