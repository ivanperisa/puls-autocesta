"use client";

import type { DayFile } from "@puls/shared";
import type { Segment } from "../lib/data";
import { daySummary } from "../lib/day";
import { num, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { Plot, PlotFigure } from "./Charts";

export function DayTraffic({ day, segments }: { day: DayFile; segments: Segment[] }) {
  const { t, lang } = useLang();
  const s = daySummary(day, segments);
  if (!s) return <p className="muted">{t.dayMissing}</p>;
  return (
    <section>
      <div className="figures three">
        <div className="figure">
          <div className="figure-value">
            {num(s.km / 1e6, lang, 1)} <span className="unit">{t.dayMln}</span>
          </div>
          <div className="muted small">{t.dayKm}</div>
        </div>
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
      <p className="muted small">{t.dayTrafficNote}</p>
      <PlotFigure
        label={t.dayTraffic}
        deps={[day, segments, lang]}
        points={s.hours.map((h) => ({ x: h.h, text: `${time(h.h, lang)}, ${num(h.vph, lang)} ${t.unitVph}` }))}
        start={s.hours.findIndex((h) => h.h === s.peak!.h)}
        make={(width) =>
          Plot.plot({
            width,
            height: 180,
            marginLeft: 48,
            y: { label: null, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
            x: { type: "band", label: null, domain: day.hoursUtc, ticks: day.hoursUtc.filter((_, i) => i % 4 === 0), tickFormat: (h: string) => time(h, lang) },
            marks: [Plot.barY(s.hours, { x: "h", y: "vph", fill: (d: { h: string }) => (d.h === s.peak!.h ? "#0b6b45" : "#9cc4b1") })],
          })
        }
      />
    </section>
  );
}
