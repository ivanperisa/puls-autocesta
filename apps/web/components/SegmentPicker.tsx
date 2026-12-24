"use client";

import type { Segment } from "../lib/data";
import { useLang } from "../lib/i18n";
import { searchStretches, type Road, type Stretch } from "../lib/roads";
import { titleCase } from "./Panel";

const MAX_HITS = 12;

/** First the motorway, then the stretch, then the direction; typing a junction skips the first step. */
export function SegmentPicker({ roads, road, query, chosen, onRoad, onPick }: { roads: Road[]; road: string | null; query: string; chosen: string[]; onRoad: (r: string) => void; onPick: (id: string) => void }) {
  const { t } = useLang();
  const typed = query.trim() !== "";
  // Without a counter there is nothing to draw.
  const counted = (s: Segment | null) => s !== null && s.properties.sensorIds.length > 0;
  const measured = roads.flatMap((r) => {
    const stretches = r.stretches.filter((st) => counted(st.down) || counted(st.up));
    return stretches.length ? [{ ...r, stretches }] : [];
  });

  if (!typed && !road)
    return (
      <ul className="pick">
        {measured.map((r) => (
          <li key={r.road}>
            <button className="pick-road" onClick={() => onRoad(r.road)}>
              <span className="shield">{r.road}</span> {titleCase(r.start)} – {titleCase(r.end)}
            </button>
          </li>
        ))}
      </ul>
    );

  const rows: { road: string; stretch: Stretch }[] = typed
    ? searchStretches(measured, query).slice(0, MAX_HITS)
    : (measured.find((r) => r.road === road)?.stretches ?? []).map((stretch) => ({ road: road!, stretch }));
  if (rows.length === 0) return <p className="muted">{typed ? t.compareNone : t.compareNoCounters(road!)}</p>;

  const way = (s: Segment | null, r: Road | undefined, down: boolean) => {
    if (!counted(s) || !r) return null;
    const p = s!.properties;
    const on = chosen.includes(s!.id);
    return (
      <button key={s!.id} disabled={on} onClick={() => onPick(s!.id)} aria-label={`${p.road} ${titleCase(p.fromJunction)} – ${titleCase(p.toJunction)}${on ? `, ${t.compareAdded}` : ""}`}>
        {on ? t.compareAdded : t.towards(titleCase(down ? r.end : r.start))}
      </button>
    );
  };
  return (
    <ul className="pick">
      {rows.map(({ road: name, stretch }) => {
        const r = roads.find((x) => x.road === name);
        return (
          <li key={stretch.key}>
            <span className="pick-name">
              {typed && <span className="shield">{name}</span>}
              <span>
                {titleCase(stretch.from)} – {titleCase(stretch.to)}
              </span>
            </span>
            <span className="pick-ways">
              {way(stretch.down, r, true)}
              {way(stretch.up, r, false)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
