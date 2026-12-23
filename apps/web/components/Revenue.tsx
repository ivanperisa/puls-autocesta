"use client";

import { useMemo, useState } from "react";
import type { RevenueFile, RevenueSegment } from "@puls/shared";
import type { Segment } from "../lib/data";
import { date, euros, num, pct, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { buildRoads } from "../lib/roads";
import { Plot, PlotFigure } from "./Charts";
import { titleCase } from "./Panel";

const TOP = 10;
const MAX_ROAD_ROWS = 12;

type Row = { key: string; road: string; from: string; to: string; id: string; eur: number; perKm: number; filled: boolean };

/** Toll value of the traffic: the whole network, by motorway and by stretch (both directions together). */
export function Revenue({ file, network }: { file: RevenueFile; network: Segment[] }) {
  const { t, lang } = useLang();
  const [by, setBy] = useState<"eur" | "perKm">("eur");
  const [all, setAll] = useState(false);

  const rows = useMemo(() => {
    const values = new Map(file.segments.map((s) => [s.id, s]));
    return buildRoads(network).flatMap(({ road, stretches }) =>
      stretches.flatMap((st): Row[] => {
        const parts = [st.down, st.up].flatMap((s) => {
          const v = s && values.get(s.id);
          return s && v ? [{ s, v }] : [];
        });
        if (parts.length === 0) return [];
        const eur = parts.reduce((a, p) => a + p.v.eur, 0);
        const km = parts[0]!.s.properties.lengthKm;
        return [{ key: st.key, road, from: titleCase(st.from), to: titleCase(st.to), id: parts[0]!.s.id, eur, perKm: eur / km, filled: parts.some((p: { v: RevenueSegment }) => p.v.filled) }];
      }),
    );
  }, [file, network]);

  const day = file.days.at(-1);
  if (!day || !file.date) return null;
  const sorted = [...rows].sort((a, b) => b[by] - a[by]);
  const shown = all ? sorted : sorted.slice(0, TOP);
  const max = sorted[0]?.[by] ?? 1;
  const roads = file.roads.filter((r) => r.eur > 0).slice(0, MAX_ROAD_ROWS);
  const silent = file.roads.filter((r) => r.tollKm - r.km >= 1);
  const partial = file.tollKm - day.km >= 1;

  return (
    <section id="zarada" className="revenue">
      <h2>{t.revenue}</h2>
      <div className="figures">
        <div className="figure">
          <div className="figure-value">{euros(day.eur, lang)}</div>
          <div className="muted small">{t.revenueDay(date(file.date, lang))}</div>
        </div>
        {file.today && (
          <div className="figure">
            <div className="figure-value">{euros(file.today.eur, lang)}</div>
            <div className="muted small">{t.revenueToday(time(file.today.throughUtc, lang))}</div>
          </div>
        )}
        <div className="figure">
          <div className="figure-value">{pct(day.eur ? day.heavyEur / day.eur : null, lang)}</div>
          <div className="muted small">{t.revenueHeavy}</div>
        </div>
      </div>
      {partial && <p className="warn small">{t.revenuePartial(pct(day.km / file.tollKm, lang), silent.map((r) => (r.km > 0 ? t.revenuePart(r.road) : r.road)).join(", "))}</p>}
      <p className="muted small">{t.revenueNote}</p>

      {file.days.length > 1 && (
        <PlotFigure
          label={t.revenueDaily}
          deps={[file, lang]}
          make={(width) =>
            Plot.plot({
              width,
              height: 170,
              marginLeft: 56,
              y: { label: t.revenueDaily, grid: true, zero: true, tickFormat: (v: number) => num(v / 1000, lang) + (lang === "en" ? "k" : " tis.") },
              x: { type: "band", label: null, tickFormat: (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.`, ticks: file.days.slice(-42).filter((_, i, a) => i % Math.ceil(a.length / 7) === 0).map((d) => d.date) },
              marks: [
                Plot.barY(file.days.slice(-42), {
                  x: "date",
                  y: "eur",
                  fill: "#0b6b45",
                  title: (d: RevenueFile["days"][number]) => `${date(d.date, lang, true)}: ${euros(d.eur, lang)} (${pct(d.km / file.tollKm, lang)} ${t.revenueCovered})`,
                }),
              ],
            })
          }
        />
      )}

      <div className="revenue-grid">
        <div>
          <h3>{t.revenueByRoad}</h3>
          <ol className="bars">
            {roads.map((r) => (
              <li key={r.road}>
                <div className="bar-head">
                  <span>
                    <span className="shield">{r.road}</span> {r.tollKm - r.km >= 1 && <span className="muted small">{t.revenueRoadPart(pct(r.km / r.tollKm, lang))}</span>}
                  </span>
                  <span className="num">{euros(r.eur, lang)}</span>
                </div>
                <Bar share={r.eur / roads[0]!.eur} />
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3>{t.revenueByStretch}</h3>
          <div className="revenue-by" role="group" aria-label={t.revenueByStretch}>
            {(["eur", "perKm"] as const).map((k) => (
              <button key={k} aria-pressed={by === k} onClick={() => setBy(k)}>
                {k === "eur" ? t.revenueTotal : t.revenuePerKm}
              </button>
            ))}
          </div>
          <ol className="bars">
            {shown.map((r) => (
              <li key={r.key}>
                <div className="bar-head">
                  <a href={`/?s=${encodeURIComponent(r.id)}${lang === "en" ? "&lang=en" : ""}`}>
                    <span className="shield">{r.road}</span> {r.from} – {r.to}
                  </a>
                  <span className="num">
                    {r.filled && "≈ "}
                    {euros(r[by], lang)}
                  </span>
                </div>
                <Bar share={r[by] / max} faint={r.filled} />
              </li>
            ))}
          </ol>
          {shown.some((r) => r.filled) && <p className="muted small">{t.revenueFilled}</p>}
          {sorted.length > TOP && (
            <button className="btn" onClick={() => setAll(!all)}>
              {all ? t.revenueLess : t.revenueAll(sorted.length)}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function Bar({ share, faint = false }: { share: number; faint?: boolean }) {
  return (
    <div className="bar" aria-hidden>
      <span className={faint ? "faint" : undefined} style={{ width: `${Math.max(1, share * 100)}%` }} />
    </div>
  );
}
