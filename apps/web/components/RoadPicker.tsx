"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FerryFile, StateNetworkFile, TransitOperator } from "@puls/shared";
import { load, type Segment } from "../lib/data";
import type { Signs } from "../lib/conditions";
import { useLang } from "../lib/i18n";
import type { Road } from "../lib/roads";
import { ALL_STATE, isState, roadNumber, stateRoadList } from "../lib/stateroads";
import { LimitSign } from "./Conditions";
import { bigPorts, FERRIES, isFerries } from "../lib/ferries";
import { useParts, type Part } from "../lib/parts";
import { isTransit, TRANSIT } from "../lib/transit";
import { Icon } from "./Icons";
import { titleCase } from "./Panel";
import { RoadFinder } from "./RoadFinder";

/** Hold the places until the network is loaded. */
const KNOWN = ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "A9", "A10", "A11"];

/** The road last seen on each network, so that switching there and back does not lose it. */
const last: { motorway: string | null; state: string } = { motorway: null, state: ALL_STATE };
const QUICK_ROADS = 9;
const QUICK_PORTS = 5;

type PickerProps = { roads: Road[]; road: string | null; onRoad: (r: string | null) => void; onSite?: (id: string) => void; /** Ferries as a third choice, on the map only; `port` is the chosen one. */ ferries?: { file: FerryFile | null | undefined; port: string | null; onPort: (id: string | null) => void }; transit?: { operators: TransitOperator[]; op: string | null; onOp: (id: string | null) => void } };

/** First the network, motorways or state roads, then a road on it. */
export function RoadPicker({ roads, road, onRoad, onSite, ferries, transit }: PickerProps) {
  const { t } = useLang();
  const row = useRef<HTMLDivElement>(null);
  const state = isState(road);
  const atSea = isFerries(road);
  const onTransit = isTransit(road);
  const [network, setNetwork] = useState<StateNetworkFile | null | undefined>(undefined);
  const [finding, setFinding] = useState(false);
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => menu.current?.contains(e.target as Node) || setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      menu.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const parts = useParts();
  const current = state ? "state" : atSea ? "ferries" : onTransit ? "transit" : "motorway";
  const nets = [
    { id: "motorway", name: t.roads, about: t.netMotorways, icon: "road" as const, road: () => last.motorway },
    { id: "state", name: t.stateRoads, about: t.netState, icon: "route" as const, road: () => last.state },
    ...(ferries ? [{ id: "ferries", name: t.ferries, about: t.netFerries, icon: "ferry" as const, road: () => FERRIES }] : []),
    ...(transit ? [{ id: "transit", name: t.transit, about: t.netTransit, icon: "bus" as const, road: () => TRANSIT }] : []),
    // A link may lead to a part that is switched off: then it shows until the person leaves it.
  ].filter((n) => n.id === "motorway" || n.id === current || parts[n.id as Part]);
  const net = nets.find((n) => n.id === current) ?? nets[0]!;
  const go = (n: (typeof nets)[number]) => {
    setOpen(false);
    if (n.id !== net.id) onRoad(n.road());
  };
  useEffect(() => {
    if (state) {
      last.state = road!;
      if (!network) void load.stateNetwork().then(setNetwork);
    } else if (!atSea && !onTransit) last.motorway = road;
  }, [state, atSea, onTransit, road, network]);
  const quick = useMemo(() => {
    const big = (network ? stateRoadList(network) : []).sort((a, b) => b.counters - a.counters).slice(0, QUICK_ROADS).map((r) => r.road);
    return (state && road !== ALL_STATE && !big.includes(road!) ? [...big.slice(0, -1), road!] : big).sort((a, b) => roadNumber(a) - roadNumber(b));
  }, [network, state, road]);
  // On phones the row scrolls: keep the chosen road in sight.
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (on) row.current!.scrollTo({ left: on.offsetLeft - row.current!.offsetLeft - (row.current!.clientWidth - on.offsetWidth) / 2, behavior: "smooth" });
  }, [road, roads.length, quick, ferries?.port, transit?.op]);
  return (
    <div className={`road-bar${state ? " on-state" : atSea ? " on-ferries" : onTransit ? " on-transit" : ""}`}>
      {nets.length > 1 && <div className={nets.length === 3 ? "net three" : "net"} role="group" aria-label={t.networkPick}>
        {nets.map((n) => (
          <button key={n.id} aria-pressed={n.id === net.id} onClick={() => go(n)}>
            {n.name}
          </button>
        ))}
      </div>}
      {nets.length > 1 && <div className="net-menu" ref={menu}>
        <button className="net-open" aria-expanded={open} aria-label={`${t.networkPick}: ${net.name}`} onClick={() => setOpen(!open)}>
          {net.name}
          <Icon name="down" size={18} />
        </button>
        {open && (
          <div className="net-list" role="group" aria-label={t.networkPick}>
            {nets.map((n) => (
              <button key={n.id} aria-pressed={n.id === net.id} className={`net-${n.id}`} onClick={() => go(n)}>
                <span className="net-sign">
                  <Icon name={n.icon} size={20} />
                </span>
                <span>
                  {n.name}
                  <span className="muted small row-note">{n.about}</span>
                </span>
                {n.id === net.id && <Icon name="check" size={20} />}
              </button>
            ))}
          </div>
        )}
      </div>}
      <div ref={row} key={state ? "state" : atSea ? "ferries" : onTransit ? "transit" : "motorway"} className="roads" role="group" aria-label={state ? t.stateLong : atSea ? t.ferries : onTransit ? t.transit : t.roads}>
        {onTransit ? (
          <>
            <button className="port" aria-pressed={!transit?.op} onClick={() => transit?.onOp(null)}>
              {t.allRoads}
            </button>
            {transit?.operators.map((o) => (
              <button key={o.id} className="port" aria-pressed={o.id === transit.op} onClick={() => transit.onOp(o.id === transit.op ? null : o.id)}>
                {o.city ?? t.railway}
              </button>
            ))}
          </>
        ) : atSea ? (
          <>
            <button className="port" aria-pressed={!ferries?.port} onClick={() => ferries?.onPort(null)}>
              {t.allRoads}
            </button>
            {ferries?.file &&
              bigPorts(ferries.file, QUICK_PORTS).map((id) => (
                <button key={id} className="port" aria-pressed={id === ferries.port} onClick={() => ferries.onPort(id === ferries.port ? null : id)}>
                  {ferries.file!.ports[id]!.name}
                </button>
              ))}
          </>
        ) : state ? (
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
