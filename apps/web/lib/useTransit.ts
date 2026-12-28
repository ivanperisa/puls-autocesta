import { useEffect, useMemo, useState } from "react";
import type { CityPlaces, TransitIndex, TransitMode, TransitNetwork } from "@puls/shared";
import type { TransitLayer } from "../components/MapView";
import { getData } from "./data";
import { localParts } from "@puls/shared";
import { current, lineRef, readChoice, stopRef } from "./transit";

export const TRANSIT_COLOUR = "#8a3a6b";
const TRAM = "#1f5fa8";
export type CityShow = { bikeParking: boolean; bikeLanes: boolean };

const NONE: CityPlaces["garages"] = [];
/** Public garages in Zagreb, for drivers: beside motorways and state roads. */
export function useGarages(on: boolean) {
  const [all, setAll] = useState<CityPlaces["garages"] | null>(null);
  useEffect(() => {
    if (on && !all) void getData<CityPlaces>("transit/zet/city.json").then((c) => c && setAll(c.garages));
  }, [on, all]);
  return { shown: on && all ? all : NONE, count: all?.length ?? null };
}

/** What the public transport network shows: cities from afar, stops and lines once an operator is chosen. */
export function useTransit(active: boolean, site: string | null) {
  const choice = useMemo(() => readChoice(active ? site : null), [active, site]);
  const [index, setIndex] = useState<TransitIndex | null | undefined>(undefined);
  // An operator shows only while its timetable runs, or once the next one is published.
  const operators = useMemo(() => ((today) => (index?.operators ?? []).filter((o) => current(o, today)))(localParts(new Date()).date), [index]);
  const op = operators.some((o) => o.id === choice.op) ? choice.op : null;
  const railway = operators.some((o) => o.id === "hz");
  const [nets, setNets] = useState<Record<string, TransitNetwork | null>>({});
  const [city, setCity] = useState<CityPlaces | null>(null);
  const [mode, setMode] = useState<TransitMode>("tram");
  const [show, setShow] = useState<CityShow>({ bikeParking: false, bikeLanes: false });
  useEffect(() => {
    if (active && !index) void getData<TransitIndex>("transit/index.json").then(setIndex);
  }, [active, index]);
  // The railway is the background of the overview.
  const wanted = active ? (op ?? (railway ? "hz" : null)) : null;
  useEffect(() => {
    if (wanted && nets[wanted] === undefined) void getData<TransitNetwork>(`transit/${wanted}/network.json`).then((n) => setNets((x) => ({ ...x, [wanted]: n })));
  }, [wanted, nets]);
  useEffect(() => {
    if (op === "zet" && !city) void getData<CityPlaces>("transit/zet/city.json").then(setCity);
  }, [op, city]);
  const net = wanted ? nets[wanted] : undefined;
  const stop = net?.stops.find((s) => s.id === choice.stop) ?? null;
  const line = net && op ? (net.lines.find((l) => lineRef(op, l) === `${op}.l.${choice.line}`) ?? null) : null;
  // Where trams and buses both run, one kind at a time: together they cover the whole city.
  const modes = useMemo(() => [...new Set((op ? (net?.lines ?? []) : []).map((l) => l.mode))].sort().reverse(), [op, net]);
  const only = modes.length > 1 ? (modes.includes(mode) ? mode : modes[0]!) : null;
  const layer = useMemo<TransitLayer | null>(() => {
    if (!active) return null;
    const on = line ? new Set([line.id]) : stop ? new Set(stop.lines) : null;
    const lines = (net?.lines ?? []).filter((l) => (on ? on.has(l.id) : !only || l.mode === only));
    const drawn = new Set(lines.map((l) => l.id));
    return {
      area: op,
      lines: lines.map((l) => ({ ref: lineRef(op ?? "hz", l), line: l.line, color: l.mode === "tram" ? TRAM : TRANSIT_COLOUR, title: [l.no, l.name].filter(Boolean).join(" "), opacity: on ? 0.95 : l.mode === "tram" ? 0.85 : op && op !== "hz" ? 0.4 : 0.6, on: !!on?.has(l.id) })),
      picked: line ? lineRef(op!, line) : null,
      stops: op ? (net?.stops ?? []).filter((s) => stop !== null || s.lines.some((l) => drawn.has(l))).map((s) => ({ ref: stopRef(op, s), lon: s.lon, lat: s.lat, name: s.name })) : [],
      cities: op ? [] : operators.filter((o) => o.city).map((o) => ({ ref: o.id, lon: o.lon, lat: o.lat, name: o.city! })),
      bikeParking: op === "zet" && show.bikeParking ? (city?.bikeParking ?? []) : [],
      bikeLanes: op === "zet" && show.bikeLanes ? (city?.bikeLanes ?? []) : [],
    };
  }, [active, op, net, operators, line, stop, only, show, city]);
  return { mode: only, setMode, loaded: index, operators, op, net, stop, line, city, show, setShow, layer };
}
