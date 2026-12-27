"use client";

import { useEffect, useRef } from "react";
import type { Segment } from "../lib/data";
import type { Signs } from "../lib/conditions";
import { useLang } from "../lib/i18n";
import type { Road } from "../lib/roads";
import { ALL_STATE, isState } from "../lib/stateroads";
import { LimitSign } from "./Conditions";
import { titleCase } from "./Panel";

/** Hold the places until the network is loaded. */
const KNOWN = ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "A9", "A10", "A11"];

export function RoadPicker({ roads, road, onRoad }: { roads: Road[]; road: string | null; onRoad: (r: string | null) => void }) {
  const { t } = useLang();
  const row = useRef<HTMLDivElement>(null);
  // On phones the row scrolls: keep the chosen motorway in sight.
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (on) row.current!.scrollTo({ left: on.offsetLeft - row.current!.offsetLeft - (row.current!.clientWidth - on.offsetWidth) / 2, behavior: "smooth" });
  }, [road, roads.length]);
  return (
    <div ref={row} className="roads" role="group" aria-label={t.roads}>
      <button aria-pressed={road === null} onClick={() => onRoad(null)}>
        {t.allRoads}
      </button>
      <button className="wide state" aria-pressed={isState(road)} onClick={() => onRoad(isState(road) ? null : ALL_STATE)}>
        {t.stateRoads}
      </button>
      {roads.length === 0 &&
        KNOWN.map((r) => (
          <button key={r} aria-pressed={false} disabled>
            {r}
          </button>
        ))}
      {roads.map((r) => (
        <button key={r.road} aria-pressed={r.road === road} onClick={() => onRoad(r.road === road ? null : r.road)} title={`${titleCase(r.start)} – ${titleCase(r.end)}`}>
          {r.road}
        </button>
      ))}
    </div>
  );
}

/** The road as a line of junctions: two carriageways side by side, each stretch coloured like the map. */
export function RoadStrip({ road, colour, label, signs, onSelect }: { road: Road; colour: (id: string) => string; label: (id: string) => string; signs: Signs | null; onSelect: (id: string) => void }) {
  const { t } = useLang();
  const cell = (s: Segment | null, down: boolean) => {
    if (!s) return <span className="cell" />;
    const limit = signs?.bySegment.get(s.id)?.limits[0];
    const value = label(s.id);
    return (
      <button className="cell" onClick={() => onSelect(s.id)} aria-label={`${titleCase(s.properties.fromJunction)} – ${titleCase(s.properties.toJunction)}: ${value || t.noData}`}>
        <span aria-hidden className="way">
          {down ? "↓" : "↑"}
        </span>
        {value || "–"}
        {limit !== undefined && limit <= 80 && <LimitSign kmh={limit} size={22} />}
      </button>
    );
  };
  return (
    <section className="strip" aria-label={road.road}>
      <h2>
        <span className="shield">{road.road}</span> {titleCase(road.start)} – {titleCase(road.end)}
      </h2>
      <div className="strip-head muted small" aria-hidden>
        <span>{t.towards(titleCase(road.end))}</span>
        <span>{t.towards(titleCase(road.start))}</span>
      </div>
      <ol>
        {road.stretches.map((st, i) => {
          const next = road.stretches[i + 1];
          return (
            <li key={st.key}>
              <div className="junction">{titleCase(st.from)}</div>
              <div className="stretch">
                <span className="lane" style={{ background: st.down ? colour(st.down.id) : "transparent" }} />
                <span className="lane" style={{ background: st.up ? colour(st.up.id) : "transparent" }} />
                {cell(st.down, true)}
                {cell(st.up, false)}
              </div>
              {(!next || next.from !== st.to) && <div className="junction">{titleCase(st.to)}</div>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
