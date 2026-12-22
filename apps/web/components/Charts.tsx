"use client";

import * as Plot from "@observablehq/plot";
import { useEffect, useRef } from "react";
import type { Grid } from "@puls/shared";
import { colorFor } from "../lib/scale";
import { num } from "../lib/format";
import type { Lang } from "../lib/i18n";

/** Renders an Observable Plot chart; re-renders when `deps` change. */
export function PlotFigure({ make, deps, label }: { make: (width: number) => Element; deps: unknown[]; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const draw = () => {
      el.replaceChildren(make(Math.max(260, el.clientWidth)));
    };
    draw();
    const ro = new ResizeObserver(() => draw());
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return <div ref={ref} className="plot" role="img" aria-label={label} />;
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
  return (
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
            <rect key={hr} x={left + hr * cw} y={top + wd * ch} width={cw - 1} height={ch - 1} rx={2} fill={colorFor("vph", c.m)} opacity={c.m === null ? 0.25 : 1}>
              <title>{`${weekdays[wd]} ${hr}:00 – ${c.m === null ? "–" : `${num(c.m, lang)} ${unit}`} (n=${c.n})`}</title>
            </rect>
          ))}
        </g>
      ))}
    </svg>
  );
}
