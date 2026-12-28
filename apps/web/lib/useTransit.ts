import { useEffect, useMemo, useState } from "react";
import type { CityPlaces, TransitIndex, TransitNetwork } from "@puls/shared";
import type { TransitLayer } from "../components/MapView";
import { getData } from "./data";
import { localParts } from "@puls/shared";
import { current, lineRef, readChoice, stopRef } from "./transit";

export const TRANSIT_COLOUR = "#8a3a6b";
const TRAM = "#1f5fa8";
export type CityShow = { garages: boolean; bikeParking: boolean; bikeLanes: boolean };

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
  const [show, setShow] = useState<CityShow>({ garages: false, bikeParking: false, bikeLanes: false });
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
  const layer = useMemo<TransitLayer | null>(() => {
    if (!active) return null;
    const on = line ? new Set([line.id]) : stop ? new Set(stop.lines) : null;
    return {
      area: op,
      lines: (net?.lines ?? []).map((l) => ({ ref: lineRef(op ?? "hz", l), line: l.line, color: l.mode === "tram" ? TRAM : TRANSIT_COLOUR, title: [l.no, l.name].filter(Boolean).join(" "), opacity: on ? (on.has(l.id) ? 0.95 : 0.08) : op && op !== "hz" ? 0.28 : 0.6, on: !!on?.has(l.id) })),
      picked: line ? lineRef(op!, line) : null,
      stops: op ? (net?.stops ?? []).filter((s) => !line || s.lines.includes(line.id)).map((s) => ({ ref: stopRef(op, s), lon: s.lon, lat: s.lat, name: s.name })) : [],
      cities: op ? [] : operators.filter((o) => o.city).map((o) => ({ ref: o.id, lon: o.lon, lat: o.lat, name: o.city! })),
      garages: op === "zet" && show.garages ? (city?.garages ?? []) : [],
      bikeParking: op === "zet" && show.bikeParking ? (city?.bikeParking ?? []) : [],
      bikeLanes: op === "zet" && show.bikeLanes ? (city?.bikeLanes ?? []) : [],
    };
  }, [active, op, net, operators, line, stop, show, city]);
  return { loaded: index, operators, op, net, stop, line, city, show, setShow, layer };
}
