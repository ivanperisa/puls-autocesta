"use client";

import { useEffect, useState } from "react";
import { addDays } from "@puls/shared";
import { load } from "../lib/data";
import { daySummary, type DayLike, type Weighed } from "../lib/day";
import { date, num, pct, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { Choice } from "./Board";
import { Plot, PlotFigure } from "./Charts";

type Props = { day: DayLike; segments: Weighed[]; firstDay: string | null; /** Where another day comes from; the motorways when left out. */ loadDay?: (date: string) => Promise<DayLike | null>; /** The first figure and the note under the title, for counters without a length. */ perCounter?: number | null };

export function DayTraffic({ day, segments, firstDay, loadDay = load.day, perCounter }: Props) {
  const { t, lang } = useLang();
  const [against, setAgainst] = useState<"none" | "day" | "week">("none");
  const [other, setOther] = useState<DayLike | null>(null);
  const has = (back: number) => firstDay !== null && addDays(day.date, -back) >= firstDay;
  const back = against === "day" && has(1) ? 1 : against === "week" && has(7) ? 7 : 0;
  const otherDate = back ? addDays(day.date, -back) : null;
  useEffect(() => {
    let current = true;
    if (!otherDate) setOther(null);
    else void loadDay(otherDate).then((d) => current && setOther(d));
    return () => {
      current = false;
    };
  }, [otherDate, loadDay]);
  const s = daySummary(day, segments);
  if (!s) return <p className="muted">{t.dayMissing}</p>;
  // The same hour of both days; a day still running is compared up to now.
  const then = new Map((other && other.date === otherDate ? daySummary(other, segments)?.hours : [])?.map((h) => [time(h.h, lang), h.vph]));
  const pairs = s.hours.flatMap((h) => ((v) => (v === undefined ? [] : [{ h: h.h, vph: h.vph, then: v }]))(then.get(time(h.h, lang))));
  const change = pairs.length ? pairs.reduce((a, p) => a + p.vph, 0) / pairs.reduce((a, p) => a + p.then, 0) - 1 : null;
  return (
    <section>
      <div className="figures three">
        {perCounter != null && (
          <div className="figure">
            <div className="figure-value">{num(perCounter, lang)}</div>
            <div className="muted small">{t.statePerCounter}</div>
          </div>
        )}
        {perCounter === undefined && <div className="figure">
          <div className="figure-value">
            {num(s.km / 1e6, lang, 1)} <span className="unit">{t.dayMln}</span>
          </div>
          <div className="muted small">{t.dayKm}</div>
        </div>}
        {s.speed !== null && (
          <div className="figure">
            <div className="figure-value">
              {num(s.speed, lang)} <span className="unit">{t.unitKmh}</span>
            </div>
            <div className="muted small">{t.daySpeed}</div>
          </div>
        )}
        <div className="figure">
          <div className="figure-value">{time(s.peak!.h, lang)}</div>
          <div className="muted small">{t.dayPeak}</div>
        </div>
      </div>
      <h3>{t.dayTraffic}</h3>
      <p className="muted small">{perCounter === undefined ? t.dayTrafficNote : t.stateHoursNote}</p>
      {has(1) && <Choice label={t.dayAgainst} name="against" options={[["none", t.againstNone], ["day", t.againstDay], ...(has(7) ? ([["week", t.againstWeek]] as const) : [])] as const} value={back === 7 ? "week" : back ? "day" : "none"} onChange={setAgainst} />}
      {change !== null && otherDate && <p>{t.againstChange(pct(change, lang, true), date(otherDate, lang, true))}</p>}
      <PlotFigure
        label={t.dayTraffic}
        deps={[day, segments, other, otherDate, lang]}
        points={s.hours.map((h) => ({ x: h.h, text: `${time(h.h, lang)}, ${num(h.vph, lang)} ${t.unitVph}${then.has(time(h.h, lang)) ? `, ${t.againstThen} ${num(then.get(time(h.h, lang)), lang)}` : ""}` }))}
        start={s.hours.findIndex((h) => h.h === s.peak!.h)}
        make={(width) =>
          Plot.plot({
            width,
            height: 180,
            marginLeft: 48,
            y: { label: null, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
            x: { type: "band", label: null, domain: day.hoursUtc, ticks: day.hoursUtc.filter((_, i) => i % 4 === 0), tickFormat: (h: string) => time(h, lang) },
            marks: [Plot.barY(s.hours, { x: "h", y: "vph", fill: (d: { h: string }) => (d.h === s.peak!.h ? "var(--bar)" : "var(--bar-soft)") }), Plot.lineY(pairs, { x: "h", y: "then", stroke: "var(--c2)", strokeWidth: 2.5 })],
          })
        }
      />
    </section>
  );
}
