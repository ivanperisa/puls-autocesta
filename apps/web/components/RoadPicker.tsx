"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { StateNetworkFile } from "@puls/shared";
import { load, type Segment } from "../lib/data";
import type { Signs } from "../lib/conditions";
import { useLang } from "../lib/i18n";
import type { Road } from "../lib/roads";
import { ALL_STATE, isState, roadNumber, stateRoadList } from "../lib/stateroads";
import { LimitSign } from "./Conditions";
import { Icon } from "./Icons";
import { titleCase } from "./Panel";
import { RoadFinder } from "./RoadFinder";

/** Hold the places until the network is loaded. */
const KNOWN = ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "A9", "A10", "A11"];

/** The road last seen on each network, so that switching there and back does not lose it. */
const last: { motorway: string | null; state: string } = { motorway: null, state: ALL_STATE };
const QUICK_ROADS = 9;

type PickerProps = { roads: Road[]; road: string | null; onRoad: (r: string | null) => void; onSite?: (id: string) => void };

/** First the network, motorways or state roads, then a road on it. */
export function RoadPicker({ roads, road, onRoad, onSite }: PickerProps) {
  const { t } = useLang();
  const row = useRef<HTMLDivElement>(null);
  const state = isState(road);
  const [network, setNetwork] = useState<StateNetworkFile | null | undefined>(undefined);
  const [finding, setFinding] = useState(false);
  useEffect(() => {
    if (state) {
      last.state = road!;
      if (!network) void load.stateNetwork().then(setNetwork);
    } else last.motorway = road;
  }, [state, road, network]);
  const quick = useMemo(() => {
    const big = (network ? stateRoadList(network) : []).sort((a, b) => b.counters - a.counters).slice(0, QUICK_ROADS).map((r) => r.road);
    return (state && road !== ALL_STATE && !big.includes(road!) ? [...big.slice(0, -1), road!] : big).sort((a, b) => roadNumber(a) - roadNumber(b));
  }, [network, state, road]);
  // On phones the row scrolls: keep the chosen road in sight.
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (on) row.current!.scrollTo({ left: on.offsetLeft - row.current!.offsetLeft - (row.current!.clientWidth - on.offsetWidth) / 2, behavior: "smooth" });
  }, [road, roads.length, quick]);
  return (
    <div className={state ? "road-bar on-state" : "road-bar"}>
      <div className="net" role="group" aria-label={t.networkPick}>
        <button aria-pressed={!state} aria-label={t.roads} onClick={() => state && onRoad(last.motorway)}>
          <span className="net-word">{t.roads}</span>
          <span className="net-letter">A</span>
        </button>
        <button aria-pressed={state} aria-label={t.stateLong} onClick={() => !state && onRoad(last.state)}>
          <span className="net-word">{t.stateRoads}</span>
          <span className="net-letter">D</span>
        </button>
      </div>
      <div ref={row} key={state ? "state" : "motorway"} className="roads" role="group" aria-label={state ? t.stateLong : t.roads}>
        {state ? (
          <>
            <button aria-pressed={road === ALL_STATE} onClick={() => onRoad(ALL_STATE)}>
              {t.allRoads}
            </button>
            <button className="find" onClick={() => setFinding(true)}>
              <Icon name="search" size={18} />
              {t.stateFind}
            </button>
            {quick.map((r) => (
              <button key={r} aria-pressed={r === road} onClick={() => onRoad(r === road ? ALL_STATE : r)}>
                {r}
              </button>
            ))}
          </>
        ) : (
          <>
            <button aria-pressed={road === null} onClick={() => onRoad(null)}>
              {t.allRoads}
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
          </>
        )}
      </div>
      {finding && <RoadFinder network={network} road={road ?? ALL_STATE} onRoad={onRoad} onSite={onSite} onClose={() => setFinding(false)} />}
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
