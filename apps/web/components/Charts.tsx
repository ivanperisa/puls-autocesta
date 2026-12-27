"use client";

import * as Plot from "@observablehq/plot";
import { useEffect, useRef, useState } from "react";
import type { Grid } from "@puls/shared";
import { colorFor } from "../lib/scale";
import { num } from "../lib/format";
import type { Lang } from "../lib/i18n";

/** One place along the x axis and what the chart says there. */
export type Point = { x: unknown; text: string };

type Scale = { apply: (v: unknown) => number; bandwidth?: number };

/**
 * Renders an Observable Plot chart; re-renders when `deps` change.
 * With `points` it can be read by pointing, tapping, dragging or arrow keys: the value stands above the chart,
 * where a finger does not cover it. With `onPick` a click or tap also opens that point.
 */
export function PlotFigure({ make, deps, label, points, start, onPick }: { make: (width: number) => Element; deps: unknown[]; label: string; points?: Point[]; start?: number; onPick?: (i: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const [marks, setMarks] = useState<{ xs: number[]; band: number; top: number; height: number } | null>(null);
  const pts = useRef(points);
  pts.current = points;
  const area = useRef<HTMLDivElement>(null);
  const before = useRef<number | null>(null);
  // A finger never "leaves" the chart: the mark goes with a tap anywhere else.
  const marked = at !== null;
  useEffect(() => {
    if (!marked) return;
    const away = (e: PointerEvent) => area.current?.contains(e.target as Node) || setAt(null);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [marked]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setAt(null);
    const draw = () => {
      const chart = make(Math.max(260, el.clientWidth));
      el.replaceChildren(chart);
      const x = (chart as Element & { scale?: (n: string) => Scale | undefined }).scale?.("x");
      const svg = chart.matches("svg") ? chart : chart.querySelector(":scope > svg");
      if (!x || !svg || !pts.current) return setMarks(null);
      const band = x.bandwidth ?? 0;
      const box = svg.getBoundingClientRect();
      setMarks({ xs: pts.current.map((p) => x.apply(p.x) + band / 2), band, top: box.top - el.getBoundingClientRect().top, height: box.height });
    };
    draw();
    const ro = new ResizeObserver(() => draw());
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  if (!points?.length) return <div ref={ref} className="plot" role="img" aria-label={label} />;
  const last = points.length - 1;
  const shown = Math.min(at ?? start ?? last, last);
  const nearest = (e: React.PointerEvent | React.MouseEvent) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    return marks?.xs.length ? marks.xs.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(marks.xs[best]! - x) ? i : best), 0) : shown;
  };
  return (
    <div className="chart">
      <p className="readout" aria-hidden>
        {points[shown]!.text}
      </p>
      <div
        ref={area}
        className={`plot-area${onPick ? " picks" : ""}`}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={shown}
        aria-valuetext={points[shown]!.text}
        onPointerDown={(e) => {
          before.current = at;
          setAt(nearest(e));
        }}
        onPointerMove={(e) => setAt(nearest(e))}
        onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}
        // The finger went on to scroll the page.
        onPointerCancel={() => setAt(null)}
        onClick={(e) => {
          const i = nearest(e);
          if (onPick) onPick(i);
          // A second tap on the same place takes the mark away.
          else if ((e.nativeEvent as PointerEvent).pointerType !== "mouse" && before.current === i) setAt(null);
        }}
        onKeyDown={(e) => {
          const to = { ArrowLeft: shown - 1, ArrowRight: shown + 1, Home: 0, End: last }[e.key];
          if (to !== undefined) {
            e.preventDefault();
            setAt(Math.min(last, Math.max(0, to)));
          } else if (onPick && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onPick(shown);
          }
        }}
      >
        <div ref={ref} className="plot" />
        {at !== null && marks?.xs[shown] !== undefined && (
          <span className={marks.band ? "plot-cursor band" : "plot-cursor"} style={{ left: marks.xs[shown]!, top: marks.top, height: marks.height, width: marks.band || undefined }} />
        )}
      </div>
    </div>
  );
}

export { Plot };

/** Weekday × hour heatmap of typical vehicles per hour, as plain SVG (keyboard-free, with titles). */
export function Heatmap({ grid, weekdays, lang, unit }: { grid: Grid; weekdays: string[]; lang: Lang; unit: string }) {
  const cw = 14;
  const ch = 18;
  const left = 34;
  const top = 14;
  const w = left + 24 * cw + 4;
  const h = top + 7 * ch + 4;
  const [at, setAt] = useState<[number, number] | null>(null);
  const cell = at && grid[at[0]]?.[at[1]];
  return (
    <>
    {cell && (
      <p className="readout">
        {weekdays[at[0]]} {at[1]}:00, {cell.m === null ? "–" : `${num(cell.m, lang)} ${unit}`}
      </p>
    )}
    <svg viewBox={`0 0 ${w} ${h}`} className="heatmap" role="img" aria-label={unit}>
      {[0, 6, 12, 18].map((hr) => (
        <text key={hr} x={left + hr * cw} y={10} className="tick">
          {hr}
        </text>
      ))}
      {grid.map((row, wd) => (
        <g key={wd}>
          <text x={0} y={top + wd * ch + 13} className="tick">
            {weekdays[wd]}
          </text>
          {row.map((c, hr) => (
            <rect key={hr} onPointerEnter={() => setAt([wd, hr])} onPointerDown={() => setAt([wd, hr])} x={left + hr * cw} y={top + wd * ch} width={cw - 1} height={ch - 1} rx={2} fill={colorFor("vph", c.m)} opacity={c.m === null ? 0.25 : 1}>
              <title>{`${weekdays[wd]} ${hr}:00 – ${c.m === null ? "–" : `${num(c.m, lang)} ${unit}`} (n=${c.n})`}</title>
            </rect>
          ))}
        </g>
      ))}
    </svg>
    </>
  );
}
