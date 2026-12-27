"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { RevenueFile, RevenueSegment } from "@puls/shared";
import type { Segment } from "../lib/data";
import { date, euros, num, pct } from "../lib/format";
import { useLang } from "../lib/i18n";
import { buildRoads } from "../lib/roads";
import { Choice } from "./Board";
import { Plot, PlotFigure } from "./Charts";
import { titleCase } from "./Panel";

const TOP = 10;
const MAX_ROAD_ROWS = 12;

type Row = { key: string; road: string; from: string; to: string; id: string; eur: number; perKm: number; filled: boolean };

/** Toll value of the traffic: the whole network, by motorway and by stretch (both directions together). */
export function Revenue({ file, network, road, onDay, onRoad }: { file: RevenueFile; network: Segment[]; road: string | null; onDay: (date: string) => void; onRoad: (road: string) => void }) {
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

  const days = file.days.slice(-42);
  const day = file.days.find((d) => d.date === file.date);
  if (!day || !file.date) return null;
  const sorted = rows.filter((r) => !road || r.road === road).sort((a, b) => b[by] - a[by]);
  const shown = all ? sorted : sorted.slice(0, TOP);
  const max = sorted[0]?.[by] ?? 1;
  const roads = file.roads.filter((r) => r.eur > 0).slice(0, MAX_ROAD_ROWS);
  const silent = file.roads.filter((r) => r.tollKm - r.km >= 1);
  const partial = file.tollKm - day.km >= 1;

  return (
    <section id="zarada" className="revenue">
      {!road && day.eur > 0 && (
        <div className="split">
          <h3>{t.revenueWho}</h3>
          <div className="split-bar" aria-hidden>
            <span style={{ flexGrow: day.eur - day.heavyEur }} />
            <span style={{ flexGrow: day.heavyEur }} />
          </div>
          <dl>
            {(
              [
                [t.revenueLight, day.eur - day.heavyEur],
                [t.revenueHeavy, day.heavyEur],
              ] as const
            ).map(([label, eur]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {euros(eur, lang)} <span className="muted">{pct(eur / day.eur, lang)}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {!road && partial && <p className="warn small">{t.revenuePartial(pct(day.km / file.tollKm, lang), silent.map((r) => (r.km > 0 ? t.revenuePart(r.road) : r.road)).join(", "))}</p>}

      {!road && file.days.length > 1 && (
        <>
        <h3>{t.revenueDaily}</h3>
        <PlotFigure
          label={t.revenueDaily}
          deps={[file, lang]}
          points={days.map((d) => ({ x: d.date, text: `${date(d.date, lang, true)}, ${euros(d.eur, lang)}` }))}
          start={days.findIndex((d) => d.date === file.date)}
          onPick={(i) => onDay(days[i]!.date)}
          make={(width) =>
            Plot.plot({
              width,
              height: 170,
              marginLeft: 56,
              y: { label: null, grid: true, zero: true, ticks: 4, tickFormat: (v: number) => (v >= 1e6 ? `${num(v / 1e6, lang, v % 1e6 ? 1 : 0)} ${lang === "en" ? "M" : "mil."}` : v ? `${num(v / 1000, lang)} ${lang === "en" ? "k" : "tis."}` : "0") },
              x: { type: "band", label: null, tickFormat: (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.`, ticks: days.filter((_, i, a) => i % Math.ceil(a.length / 7) === 0).map((d) => d.date) },
              marks: [
                Plot.barY(days, {
                  x: "date",
                  y: "eur",
                  fill: (d: RevenueFile["days"][number]) => (d.date === file.date ? "var(--bar)" : "var(--bar-soft)"),
                }),
              ],
            })
          }
        />
        <p className="muted small">{t.revenuePick}</p>
        </>
      )}

      <div className="revenue-grid">
        {!road && <div>
          <h3>{t.revenueByRoad}</h3>
          <ol className="bars">
            {roads.map((r) => (
              <li key={r.road}>
                <button className="bar-row" onClick={() => onRoad(r.road)}>
                <span className="bar-head">
                  <span>
                    <span className="shield">{r.road}</span> {r.tollKm - r.km >= 1 && <span className="muted small">{t.revenueRoadPart(pct(r.km / r.tollKm, lang))}</span>}
                  </span>
                  <span className="num">{euros(r.eur, lang)}</span>
                </span>
                <Bar share={r.eur / roads[0]!.eur} />
                </button>
              </li>
            ))}
          </ol>
        </div>}
        <div>
          <h3>{t.revenueByStretch}</h3>
          <Choice label={t.revenueByStretch} name="revenue-by" options={[["eur", t.revenueTotal], ["perKm", t.revenuePerKm]] as const} value={by} onChange={setBy} />
          <ol className="bars">
            {shown.map((r) => (
              <li key={r.key}>
                <div className="bar-head">
                  <Link prefetch={false} href={`/?s=${encodeURIComponent(r.id)}${lang === "en" ? "&lang=en" : ""}`}>
                    <span className="shield">{r.road}</span> {r.from} – {r.to}
                  </Link>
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
      <p className="muted small">{t.revenueNote}</p>
    </section>
  );
}

export function Bar({ share, faint = false }: { share: number; faint?: boolean }) {
  return (
    <span className="bar" aria-hidden>
      <span className={faint ? "faint" : undefined} style={{ width: `${Math.max(1, share * 100)}%` }} />
    </span>
  );
}
