"use client";

import { euros, num, pct } from "../lib/format";
import { useLang } from "../lib/i18n";
import { MONTHS, ROADS_2025, YEARS } from "../lib/official";
import { Plot, PlotFigure } from "./Charts";
import { Bar } from "./Revenue";

const MLN = 1_000_000;
const COLORS = ["#9aa3ab", "var(--bar)"];

/** What HAC reports it collected, year by year. */
export function RevenueYears({ road }: { road: string | null }) {
  const { t, lang } = useLang();
  const last = YEARS[0]!;
  const max = Math.max(...YEARS.map((y) => y.eur));
  const mln = (v: number) => `${num(v / MLN, lang, 1)} ${t.yearsMln}`;
  const notes = { arz: t.yearsArz, covid: t.yearsCovid, price: t.yearsPrice };
  const months = Object.entries(MONTHS).flatMap(([year, values]) => values.map((v, i) => ({ year, month: i + 1, v: v / MLN })));

  return (
    <section id="godine" className="revenue">
      <p className="muted small">
        {t.yearsNote} {t.yearsPerDay(last.year, euros(last.eur / 365, lang))}
      </p>
      <div className="revenue-grid">
        <div>
        <h3>{t.years}</h3>
        <ol className="bars">
          {YEARS.map((y, i) => {
            const before = YEARS[i + 1];
            return (
              <li key={y.year}>
                <div className="bar-head">
                  <span>
                    <strong>{y.year}</strong> <span className="muted small">{[before && pct(y.eur / before.eur - 1, lang, true), y.note && notes[y.note]].filter(Boolean).join(", ")}</span>
                  </span>
                  <span className="num">{mln(y.eur)}</span>
                </div>
                <Bar share={y.eur / max} />
              </li>
            );
          })}
        </ol>
        </div>
        <div>
          <h3>{t.yearsRoads(last.year)}</h3>
          <ol className="bars">
            {ROADS_2025.map((r) => (
              <li key={r.from + r.to} className={road && !r.roads.includes(road) ? "dim" : undefined}>
                <div className="bar-head">
                  <span>
                    {r.roads.map((x) => (
                      <span key={x}>
                        <span className="shield">{x}</span>{" "}
                      </span>
                    ))}
                    {r.from} – {r.to}
                  </span>
                  <span className="num">{mln(r.eur)}</span>
                </div>
                <Bar share={r.eur / ROADS_2025[0]!.eur} />
              </li>
            ))}
          </ol>
        </div>
      </div>
      <h3>{t.yearsMonths}</h3>
      <PlotFigure
        label={`${t.years}: ${t.yearsMonths}`}
        deps={[lang]}
        points={Array.from({ length: 12 }, (_, i) => ({ x: i + 1, text: [`${i + 1}. ${t.yearsMonth}`, ...months.filter((m) => m.month === i + 1).map((m) => `${m.year}${lang === "en" ? "" : "."}: ${num(m.v, lang, 1)} ${t.yearsMln}`)].join("\n") }))}
        make={(width) =>
          Plot.plot({
            width,
            height: 220,
            marginLeft: 40,
            y: { label: t.yearsMln, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
            x: { label: t.yearsMonth, ticks: 12, tickFormat: (m: number) => `${m}${lang === "en" ? "" : "."}` },
            color: { domain: Object.keys(MONTHS), range: COLORS, legend: true },
            marks: [
              Plot.lineY(months, { x: "month", y: "v", stroke: "year", strokeWidth: 2.5 }),
              Plot.dot(months, { x: "month", y: "v", fill: "year", r: 3 }),
            ],
          })
        }
      />
      <p className="muted small">
        {t.yearsSource} <a href="https://www.hac.hr/hr/cestarina/izvjestaj-o-naplacenim-cestarinama">hac.hr</a>
      </p>
    </section>
  );
}
