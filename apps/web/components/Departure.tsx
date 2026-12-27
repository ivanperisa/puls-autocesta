"use client";

import { useEffect, useMemo, useState } from "react";
import { addDays, localParts, type DayFile } from "@puls/shared";
import { load, type Segment } from "../lib/data";
import { DAYS, departures } from "../lib/departure";
import { duration, num } from "../lib/format";
import { useLang } from "../lib/i18n";
import { Plot, PlotFigure } from "./Charts";

/** Below this the hour of leaving hardly matters. */
const FLAT_S = 5 * 60;
const clock = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** When to leave: how much longer the trip took at each hour on the last days. */
export function Departure({ legs }: { legs: Segment[] }) {
  const { t, lang } = useLang();
  const [days, setDays] = useState<DayFile[] | null>(null);
  useEffect(() => {
    let current = true;
    const today = localParts(new Date()).date;
    void Promise.all(Array.from({ length: DAYS }, (_, i) => load.day(addDays(today, -1 - i)))).then((d) => current && setDays(d.filter((x) => x !== null)));
    return () => {
      current = false;
    };
  }, []);
  const d = useMemo(() => days && departures(days, legs), [days, legs]);
  if (!d) return null;
  const fastest = d.hours[d.best]!;
  const hour = localParts(new Date()).hour;
  const rows = d.hours.map((s, h) => ({ h, s, more: (s - fastest) / 60 }));
  return (
    <section>
      <h3>{t.leaveWhen}</h3>
      <p>{d.hours[d.worst]! - fastest < FLAT_S ? t.leaveAny : t.leaveBest(clock(d.best), duration(fastest, lang), clock(d.worst), duration(d.hours[d.worst]!, lang))}</p>
      <PlotFigure
        label={t.leaveWhen}
        deps={[d, hour, lang]}
        start={hour}
        points={rows.map((r) => ({ x: r.h, text: `${t.leaveAt(clock(r.h))} ${duration(r.s, lang)}` }))}
        make={(width) =>
          Plot.plot({
            width,
            height: 130,
            marginLeft: 44,
            y: { label: null, grid: true, ticks: 3, domain: [0, Math.max(10, ...rows.map((r) => r.more))], tickFormat: (v: number) => `+${num(v, lang)} min` },
            x: { type: "band", label: null, ticks: [0, 4, 8, 12, 16, 20], tickFormat: clock },
            marks: [Plot.barY(rows, { x: "h", y: "more", fill: (r: { h: number }) => (r.h === hour ? "var(--bar)" : "var(--bar-soft)") }), Plot.ruleY([0], { stroke: "var(--muted)" })],
          })
        }
      />
      <p className="muted small">{t.leaveNote(d.days)}</p>
    </section>
  );
}
