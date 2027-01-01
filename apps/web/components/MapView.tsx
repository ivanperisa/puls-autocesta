"use client";
import { RoadLoader } from "./Skeleton";
import type * as GeoJSON from "geojson";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, MapMouseEvent, Popup as MlPopup, IControl } from "maplibre-gl";
import type { Camera, PublicEvent, RestArea } from "@puls/shared";
import { icy, type SignSpot, type Weather } from "../lib/conditions";
import { useDark } from "../lib/theme";
import { eventKind } from "../lib/events";
import { titleCase } from "./Panel";
import type { Segment, TollStation, TruckPark } from "../lib/data";
import type { Place } from "../lib/route";

export type SegmentStyle = { color: string; label: string; title: string };
export type View = { lon: number; lat: number; zoom: number; explicit?: boolean };

type Props = {
  /** Opens the list of layers; without it the map has no button for it. */
  onLayers: (() => void) | null;
  layersLabel: string;
  label: string;
  segments: Segment[];
  styles: Map<string, SegmentStyle>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  events: PublicEvent[];
  eventTitle: (e: PublicEvent) => string;
  /** Motorway being browsed: the others fade and the map moves to it. */
  road: string | null;
  /** Segments of the entered trip: everything else fades. */
  route: Set<string> | null;
  signs: SignSpot[];
  signTitle: (s: SignSpot) => string;
  chargers: RestArea[];
  meteo: Weather[];
  meteoTitle: (s: Weather) => string;
  restAreas: RestArea[];
  restTitle: (r: RestArea) => string;
  cameras: Camera[];
  onCamera: (id: string) => void;
  cameraTitle: (c: Camera) => string;
  /** The camera being watched: marked and kept in sight beside its picture. */
  watching: Camera | null;
  trucks: TruckPark[];
  truckTitle: (p: TruckPark) => string;
  tolls: TollStation[];
  tollTitle: (s: TollStation) => string;
  /** Opens another page without leaving the site, so the map stays. */
  onLink: (href: string) => void;
  /** Link under a toll station that the price list knows. */
  tollLink: (s: TollStation) => { href: string; text: string } | null;
  /** The state road beside the trip. */
  oldRoad: [number, number][][];
  /** State roads in place of the motorways, which only stay as a faint background. */
  state: StateLayer | null;
  /** The trip can be marked on the map: by a tap while `on`, by a long press or the right button at any time. */
  pick: { on: boolean; start: [number, number] | null; startIsFrom: boolean; at: (at: { lon: number; lat: number }, kmPerPx: number) => { place: Place; title: string; note: string | null } | null; onTap: (p: Place) => void; onSet: (field: "from" | "to", p: Place) => void; from: string; to: string };
  garages: { name: string; lon: number; lat: number }[];
  show: { cameras: boolean; trucks: boolean; tolls: boolean; events: boolean; signs: boolean; chargers: boolean; meteo: boolean; rest: boolean; labels: boolean };
  view: View;
  onView: (v: View) => void;
};

/** Public transport: cities from afar, stops and lines of one operator up close. */
export type TransitLayer = {
  /** The chosen operator; the map moves to it. */
  area: string | null;
  lines: { ref: string; line: [number, number][][]; color: string; title: string; opacity: number; on: boolean }[];
  picked: string | null;
  stops: { ref: string; lon: number; lat: number; name: string }[];
  cities: { ref: string; lon: number; lat: number; name: string }[];
  bikeParking: [number, number][];
  bikeLanes: [number, number][][];
};

export type StateLayer = {
  transit: TransitLayer | null;
  roads: Record<string, [number, number][][]>;
  /** "D8" when one road is chosen. */
  road: string | null;
  sites: { id: string; lon: number; lat: number; road: string | null; color: string; label: string; title: string }[];
  selectedSite: string | null;
  /** Closed and dug-up stretches. */
  works: { type: PublicEvent["type"]; line: [number, number][] }[];
  /** Ferry lines; with `ports` they are the subject of the map, else only where a road goes on. */
  ferries: { no: string; line: [number, number][][]; title: string; opacity: number; on: boolean }[];
  ports: boolean;
  onFerry: (no: string) => void;
  /** A notice picked from the list. */
  focus: { lon: number; lat: number; title: string } | null;
  onSite: (id: string | null) => void;
  onRoad: (road: string) => void;
};

const STYLE_URL = process.env.NEXT_PUBLIC_MAP_STYLE ?? "https://tiles.openfreemap.org/styles/positron";
const EVENT_COLORS: Record<string, string> = { accident: "#b3261e", closure: "#1b2420", partial: "#b45f06", exit: "#b45f06", roadworks: "#b45f06", weather: "#2b6cb0", other: "#5f6b66" };

const COAST: [number, number, number, number] = [14.0, 42.6, 18.2, 45.35];

const isDark = () => document.documentElement.dataset.theme === "dark";

/** Night colours for the base map, by layer. The first match counts. */
const NIGHT: [RegExp, Record<string, string>][] = [
  [/^background$/, { "background-color": "#18211d" }],
  [/^water$/, { "fill-color": "#0e181f" }],
  [/^waterway$/, { "line-color": "#0e181f" }],
  [/^(park|landcover)/, { "fill-color": "#1c2722" }],
  [/^landuse/, { "fill-color": "#1f2925" }],
  [/^building/, { "fill-color": "#232e29", "fill-outline-color": "#2b3732" }],
  [/^(aeroway-area|road_area)/, { "fill-color": "#1f2925" }],
  [/casing|dashline/, { "line-color": "#1f2925" }],
  [/^highway_(major|motorway)|^tunnel/, { "line-color": "#3c4a44" }],
  [/^(highway|road|railway|aeroway)[_-](?!name|shield)|^railway$/, { "line-color": "#2c3833" }],
  [/^boundary/, { "line-color": "#66756e" }],
  [/^water.*label/, { "text-color": "#7f9db3", "text-halo-color": "#0e181f" }],
  [/^highway-name/, { "text-color": "#8e9c95", "text-halo-color": "#18211d" }],
  [/^(label|airport)/, { "text-color": "#c3cdc8", "text-halo-color": "#18211d" }],
];
/** The site's own layers: [layer, property, by day, by night]. */
const OWN: [string, string, string, string][] = [
  ["oldroad-casing", "line-color", "#ffffff", "#0c110f"],
  ["oldroad", "line-color", "#1f5fa8", "#6ea8e8"],
  ["state-roads", "line-color", "#7d9cc4", "#4d6a90"],
  ["state-road", "line-color", "#1f5fa8", "#6ea8e8"],
  ["state-sites", "circle-stroke-color", "#ffffff", "#0c110f"],
  ["state-selected", "circle-stroke-color", "#111111", "#ffffff"],
  ["state-labels", "text-color", "#1d2730", "#e6ece9"],
  ["state-labels", "text-halo-color", "#ffffff", "#0c110f"],
  ["ferries", "line-color", "#0e7490", "#4cb8cf"],
  ["ferry-names", "text-color", "#0e6076", "#8fd6e6"],
  ["ferry-names", "text-halo-color", "#ffffff", "#0c110f"],
  ["transit-names", "text-color", "#1d2730", "#e6ece9"],
  ["transit-names", "text-halo-color", "#ffffff", "#0c110f"],
  ["transit-city-names", "text-color", "#1d2730", "#e6ece9"],
  ["transit-city-names", "text-halo-color", "#ffffff", "#0c110f"],
  ["transit-stops", "circle-color", "#ffffff", "#0c110f"],
  ["transit-stops", "circle-stroke-color", "#8a3a6b", "#e3a9cb"],
  ["state-names", "text-color", "#1f5fa8", "#9cc4f0"],
  ["state-names", "text-halo-color", "#ffffff", "#0c110f"],
  ["segments-casing", "line-color", "#ffffff", "#0c110f"],
  ["segments-selected", "line-color", "#111111", "#ffffff"],
  ["segments-labels", "text-color", "#1d2730", "#e6ece9"],
  ["segments-labels", "text-halo-color", "#ffffff", "#0c110f"],
  ["junction-names", "text-color", "#1b2420", "#ffffff"],
  ["junction-names", "text-halo-color", "#ffffff", "#0c110f"],
];
const byDay = new WeakMap<MlMap, Map<string, unknown>>();

/** Recolours the map in place, so changing the look loads nothing again. */
function paintMap(m: MlMap, night: boolean) {
  const day = byDay.get(m) ?? byDay.set(m, new Map()).get(m)!;
  const set = (layer: string, prop: string, value: unknown) => m.setPaintProperty(layer, prop as "line-color", value as string);
  for (const { id } of m.getStyle().layers) {
    const own = OWN.filter((o) => o[0] === id);
    for (const [, prop, light, dark] of own) set(id, prop, night ? dark : light);
    if (own.length) continue;
    const found = NIGHT.find(([re]) => re.test(id));
    for (const [prop, value] of Object.entries(found?.[1] ?? {})) {
      const k = `${id}|${prop}`;
      if (!day.has(k)) day.set(k, m.getPaintProperty(id, prop as "line-color"));
      if (night || day.has(k)) set(id, prop, night ? value : day.get(k));
    }
  }
}

/** A button of ours among the map's own. */
function layersButton(latest: { current: Props }): IControl {
  const box = document.createElement("div");
  box.className = "maplibregl-ctrl maplibregl-ctrl-group layers-ctrl";
  const b = document.createElement("button");
  b.type = "button";
  b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="m12 4 8.500 4.500L12 13 3.500 8.500 12 4Zm-8.500 8.500L12 17l8.500-4.500M3.500 16.500 12 21l8.500-4.500"/></svg>';
  b.onclick = () => latest.current.onLayers?.();
  box.append(b);
  return { onAdd: () => box, onRemove: () => box.remove() };
}

type FC = GeoJSON.FeatureCollection;

export function MapView(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const note = useRef<MlPopup | null>(null);
  const ready = useRef(false);
  const [mapReady, setMapReady] = useState(false);
  const dark = useDark();
  const latest = useRef(p);
  latest.current = p;

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    let popup: MlPopup | null = null;
    import("maplibre-gl").then((ml) => {
      if (cancelled || !box.current) return;
      ml.setWorkerUrl(new URL("/maplibre/maplibre-gl-worker.mjs", location.href).href);
      const m = new ml.Map({
        container: box.current,
        style: STYLE_URL,
        center: [p.view.lon, p.view.lat],
        zoom: p.view.zoom,
        minZoom: 5,
        maxZoom: 16,
        attributionControl: { compact: true },
        cooperativeGestures: false,
      });
      map.current = m;
      m.jumpTo({ center: [p.view.lon, p.view.lat], padding: covered(box.current) });
      m.on("resize", () => keepClear(m));
      // Fingers pinch; buttons are for mice.
      if (matchMedia("(pointer: fine)").matches) m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      m.addControl(new ml.GeolocateControl({ trackUserLocation: false }), "top-right");
      m.addControl(layersButton(latest), "top-right");
      popup = new ml.Popup({ closeButton: false, closeOnClick: false, maxWidth: "260px", className: "hover-popup" });
      note.current = popup;

      m.on("style.load", () => {
        // Latin names only: the others doubled the labels and brought half a megabyte of letters.
        for (const l of m.getStyle().layers) if (l.type === "symbol" && JSON.stringify(l.layout?.["text-field"] ?? "").includes("nonlatin")) m.setLayoutProperty(l.id, "text-field", ["coalesce", ["get", "name:hr"], ["get", "name:latin"], ["get", "name"]]);
        paintMap(m, isDark());
      });
      m.on("load", () => {
        const empty: FC = { type: "FeatureCollection", features: [] };
        m.addSource("segments", { type: "geojson", data: empty, promoteId: "id" });
        m.addSource("events", { type: "geojson", data: empty });
        m.addSource("meteo", { type: "geojson", data: empty });
        m.addSource("rest", { type: "geojson", data: empty });
        for (const id of ["signs", "chargers", "junctions", "ends", "watching", "cameras", "trucks", "tolls", "oldroad", "ferries", "state-roads", "state-works", "state-sites", "transit-lines", "transit-stops", "transit-cities", "garages", "bike-parking", "bike-lanes"]) m.addSource(id, { type: "geojson", data: empty });
        for (const kmh of LIMITS) m.addImage(`limit-${kmh}`, drawLimit(kmh), { pixelRatio: 3 });
        m.addImage("sign-warning", drawTriangle("!"), { pixelRatio: 3 });
        m.addImage("sign-slippery", drawTriangle("drop"), { pixelRatio: 3 });
        m.addImage("sign-closed", drawClosed(), { pixelRatio: 3 });
        m.addImage("works", drawWorks(), { pixelRatio: 3 });
        m.addImage("charger", drawCharger(), { pixelRatio: 3 });
        m.addImage("camera", drawCamera(), { pixelRatio: 3 });
        m.addImage("view", drawView(), { pixelRatio: 3 });
        m.addImage("garage", drawLetter("P", "#6a4c93", "#fff", 8), { pixelRatio: 3 });
        m.addImage("truck", drawLetter("P", "#1f5fa8", "#fff", 8), { pixelRatio: 3 });
        m.addImage("toll", drawLetter("€", "#fff", "#0b6b45", 24), { pixelRatio: 3 });
        // Each direction is drawn on its right-hand side of the road (driving on the right).
        const offset = ["interpolate", ["exponential", 1.5], ["zoom"], 6, 1.2, 10, 3, 14, 7] as unknown as number;
        const ramp = (extra: number) => ["interpolate", ["exponential", 1.5], ["zoom"], 6, 2 + extra, 10, 4 + extra, 14, 8 + extra] as unknown as number;
        const width = ramp(0);
        m.addLayer({ id: "oldroad-casing", type: "line", source: "oldroad", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 6 } });
        m.addLayer({ id: "oldroad", type: "line", source: "oldroad", layout: { "line-join": "round" }, paint: { "line-color": "#1f5fa8", "line-width": 3, "line-dasharray": [2, 1] } });
        const sail = (extra: number) => ["interpolate", ["linear"], ["zoom"], 6, ["case", ["get", "on"], 3.5 + extra, 1.4 + extra], 10, ["case", ["get", "on"], 5 + extra, 2.5 + extra], 14, ["case", ["get", "on"], 6 + extra, 4 + extra]] as unknown as number;
        m.addLayer({ id: "ferries", type: "line", source: "ferries", layout: { "line-join": "round" }, paint: { "line-color": "#0e7490", "line-width": sail(0), "line-dasharray": [3, 1.2], "line-opacity": ["get", "opacity"] as unknown as number } });
        m.addLayer({
          id: "ferry-names",
          type: "symbol",
          source: "ferries",
          minzoom: 9,
          filter: [">=", ["get", "opacity"], 0.5],
          layout: { "symbol-placement": "line", "symbol-spacing": 300, "text-field": ["get", "no"], "text-size": 12, "text-font": ["Noto Sans Bold"], "text-rotation-alignment": "viewport" },
          paint: { "text-color": "#0e6076", "text-halo-color": "#ffffff", "text-halo-width": 2 },
        });
        m.addLayer({ id: "state-roads", type: "line", source: "state-roads", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#7d9cc4", "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.8, 10, 2, 14, 4], "line-opacity": ["get", "opacity"] as unknown as number } });
        m.addLayer({ id: "state-road", type: "line", source: "state-roads", filter: ["==", ["get", "road"], ""], layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#1f5fa8", "line-width": ["interpolate", ["linear"], ["zoom"], 6, 3, 10, 5, 14, 8] } });
        m.addLayer({ id: "state-works", type: "line", source: "state-works", minzoom: 8, layout: { "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3, 12, 6], "line-dasharray": [1.5, 1] } });
        m.addLayer({
          id: "state-names",
          type: "symbol",
          source: "state-roads",
          minzoom: 8.5,
          layout: { "symbol-placement": "line", "symbol-spacing": 350, "text-field": ["get", "road"], "text-size": 12, "text-font": ["Noto Sans Bold"], "text-rotation-alignment": "viewport" },
          paint: { "text-color": "#1f5fa8", "text-halo-color": "#ffffff", "text-halo-width": 2 },
        });
        m.addLayer({ id: "bike-lanes", type: "line", source: "bike-lanes", minzoom: 10, layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#2e7d32", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.8, 14, 2.5] } });
        m.addLayer({ id: "transit-lines", type: "line", source: "transit-lines", layout: { "line-join": "round", "line-cap": "round", "line-sort-key": ["get", "opacity"] }, paint: { "line-color": ["get", "color"], "line-opacity": ["get", "opacity"], "line-width": ["interpolate", ["linear"], ["zoom"], 6, ["case", ["get", "on"], 3, 1.2], 12, ["case", ["get", "on"], 5, 2.5], 15, ["case", ["get", "on"], 7, 4]] } });
        m.addLayer({ id: "transit-stops", type: "circle", source: "transit-stops", minzoom: 6.5, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 1.5, 11, 2.5, 14, 6, 16, 9], "circle-color": "#ffffff", "circle-stroke-color": "#8a3a6b", "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 7, 1, 14, 2.5] } });
        m.addLayer({ id: "bike-parking", type: "circle", source: "bike-parking", minzoom: 11, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 2, 15, 6], "circle-color": "#2e7d32", "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5 } });
        m.addLayer({ id: "transit-selected", type: "circle", source: "transit-stops", filter: ["==", ["get", "ref"], ""], paint: { "circle-radius": 9, "circle-color": "#8a3a6b", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
        m.addLayer({
          id: "transit-names",
          type: "symbol",
          source: "transit-stops",
          minzoom: 13.7,
          layout: { "text-field": ["get", "name"], "text-size": 12, "text-font": ["Noto Sans Bold"], "text-variable-anchor": ["left", "right", "top", "bottom"], "text-radial-offset": 0.8 },
          paint: { "text-color": "#1d2730", "text-halo-color": "#ffffff", "text-halo-width": 1.6 },
        });
        m.addLayer({ id: "transit-cities", type: "circle", source: "transit-cities", paint: { "circle-radius": 11, "circle-color": "#8a3a6b", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
        m.addLayer({
          id: "transit-city-names",
          type: "symbol",
          source: "transit-cities",
          layout: { "text-field": ["get", "name"], "text-size": 14, "text-font": ["Noto Sans Bold"], "text-variable-anchor": ["left", "right", "bottom", "top"], "text-radial-offset": 1.1, "text-allow-overlap": true },
          paint: { "text-color": "#1d2730", "text-halo-color": "#ffffff", "text-halo-width": 2 },
        });
        m.addLayer({ id: "segments-casing", type: "line", source: "segments", layout: { "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": ramp(2), "line-offset": offset, "line-opacity": ["get", "opacity"] as unknown as number } });
        m.addLayer({
          id: "segments-selected",
          type: "line",
          source: "segments",
          filter: ["==", ["get", "id"], ""],
          layout: { "line-cap": "round" },
          paint: { "line-color": "#111", "line-width": ramp(4), "line-offset": offset, "line-opacity": 0.85 },
        });
        m.addLayer({ id: "segments", type: "line", source: "segments", layout: { "line-cap": "round" }, paint: { "line-color": ["get", "color"], "line-width": width, "line-offset": offset, "line-opacity": ["get", "opacity"] as unknown as number } });
        m.addLayer({
          id: "segments-labels",
          type: "symbol",
          source: "segments",
          minzoom: 8.5,
          layout: { "symbol-placement": "line", "text-field": ["get", "label"], "text-size": 11, "text-offset": [0, 1.1], "symbol-spacing": 400, "text-font": ["Noto Sans Regular"] },
          paint: { "text-color": "#1d2730", "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
        });
        m.addLayer({ id: "junctions", type: "circle", source: "junctions", minzoom: 7.5, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 7.5, 1.5, 11, 4], "circle-color": "#ffffff", "circle-stroke-color": "#1b2420", "circle-stroke-width": 1.5 } });
        m.addLayer({
          id: "junction-names",
          type: "symbol",
          source: "junctions",
          minzoom: 8.5,
          layout: { "text-field": ["get", "name"], "text-size": 12, "text-font": ["Noto Sans Bold"], "text-variable-anchor": ["left", "right", "top", "bottom"], "text-radial-offset": 0.8, "text-justify": "auto" },
          paint: { "text-color": "#1b2420", "text-halo-color": "#ffffff", "text-halo-width": 1.8 },
        });
        const dot = (extra: number) => ["interpolate", ["linear"], ["zoom"], 6, 3.5 + extra, 9, 7 + extra, 12, 10 + extra] as unknown as number;
        m.addLayer({ id: "state-sites", type: "circle", source: "state-sites", layout: { "circle-sort-key": ["get", "rank"] }, paint: { "circle-radius": dot(0), "circle-color": ["get", "color"], "circle-opacity": ["get", "opacity"], "circle-stroke-opacity": ["get", "opacity"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.2 } });
        m.addLayer({ id: "state-selected", type: "circle", source: "state-sites", filter: ["==", ["get", "id"], ""], paint: { "circle-radius": dot(4), "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#111111", "circle-stroke-width": 3 } });
        m.addLayer({
          id: "state-labels",
          type: "symbol",
          source: "state-sites",
          minzoom: 9.5,
          layout: { "text-field": ["get", "label"], "text-size": 12, "text-font": ["Noto Sans Bold"], "text-variable-anchor": ["left", "right"], "text-radial-offset": 1.1 },
          paint: { "text-color": "#1d2730", "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
        });
        m.addLayer({ id: "rest", type: "circle", source: "rest", minzoom: 8, paint: { "circle-radius": 4, "circle-color": "#ffffff", "circle-stroke-color": "#2e7d32", "circle-stroke-width": 2 } });
        m.addLayer({
          id: "meteo",
          type: "circle",
          source: "meteo",
          paint: {
            "circle-radius": ["interpolate", ["linear"], ["coalesce", ["get", "gust"], 0], 0, 4, 60, 8, 100, 12],
            "circle-color": ["case", ["get", "icy"], "#b3261e", ["step", ["coalesce", ["get", "gust"], 0], "#b3d4e6", 40, "#5dade2", 70, "#8e44ad", 100, "#5b2c6f"]],
            "circle-opacity": 0.85,
            "circle-stroke-color": "#fff",
            "circle-stroke-width": 1,
          },
        });
        m.addLayer({
          id: "events",
          type: "circle",
          source: "events",
          filter: [">=", ["zoom"], ["get", "from"]],
          paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 3, 8, 7, 12, 10], "circle-color": "#ffffff", "circle-stroke-color": ["get", "color"], "circle-stroke-width": 2 },
        });
        m.addLayer({
          id: "events-icon",
          type: "symbol",
          source: "events",
          minzoom: 8,
          layout: { "text-field": ["get", "icon"], "text-size": 10, "text-allow-overlap": true, "text-font": ["Noto Sans Bold"] },
          paint: { "text-color": ["get", "color"] },
        });
        m.addLayer({ id: "events-works", type: "symbol", source: "events", minzoom: 8, filter: ["==", ["get", "icon"], ""], layout: { "icon-image": "works", "icon-size": ["interpolate", ["linear"], ["zoom"], 8, 0.55, 12, 0.8], "icon-allow-overlap": true, "icon-ignore-placement": true } });
        // Colliding signs give way to the lower limit.
        m.addLayer({ id: "signs", type: "symbol", source: "signs", minzoom: 8, filter: [">=", ["zoom"], ["get", "from"]], layout: { "icon-image": ["get", "icon"], "icon-size": ["interpolate", ["linear"], ["zoom"], 8, 0.7, 12, 1.1], "symbol-sort-key": ["get", "rank"], "icon-padding": 1 } });
        m.addLayer({ id: "chargers", type: "symbol", source: "chargers", layout: { "icon-image": "charger", "icon-size": ["interpolate", ["linear"], ["zoom"], 6, 0.7, 11, 1.1], "icon-allow-overlap": true } });
        const size = ["interpolate", ["linear"], ["zoom"], 7, 0.7, 12, 1.1] as unknown as number;
        m.addLayer({ id: "tolls", type: "symbol", source: "tolls", minzoom: 7, layout: { "icon-image": "toll", "icon-size": size, "icon-padding": 0 } });
        m.addLayer({ id: "garages", type: "symbol", source: "garages", minzoom: 6.5, layout: { "icon-image": "garage", "icon-size": size, "icon-padding": 0 } });
        m.addLayer({ id: "trucks", type: "symbol", source: "trucks", minzoom: 6.5, layout: { "icon-image": "truck", "icon-size": size, "icon-padding": 0 } });
        m.addLayer({ id: "watching-view", type: "symbol", source: "watching", filter: ["has", "bearing"], layout: { "icon-image": "view", "icon-rotate": ["get", "bearing"], "icon-rotation-alignment": "map", "icon-allow-overlap": true, "icon-ignore-placement": true } });
        m.addLayer({ id: "watching", type: "circle", source: "watching", paint: { "circle-radius": 17, "circle-color": "#ffffff", "circle-stroke-color": "#0b6b45", "circle-stroke-width": 4 } });
        m.addLayer({ id: "cameras", type: "symbol", source: "cameras", minzoom: 8.5, layout: { "icon-image": "camera", "icon-size": size, "icon-padding": 0 } });
        m.addLayer({ id: "watching-icon", type: "symbol", source: "watching", layout: { "icon-image": "camera", "icon-size": 1.2, "icon-allow-overlap": true } });
        m.addLayer({ id: "ends", type: "circle", source: "ends", paint: { "circle-radius": 7, "circle-color": ["get", "color"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
        ready.current = true;
        paintMap(m, isDark());
        sync();
        // Credits are readable at first, then fold into the (i) button on phones.
        if (isPhone(m.getContainer())) setTimeout(() => m.getContainer().querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show"), 5000);
        if (!latest.current.view.explicit) {
          const el = m.getContainer();
          const all = latest.current.segments.flatMap((x) => x.geometry.coordinates);
          if (all.length) {
            const xs = all.map((c) => c[0]);
            const ys = all.map((c) => c[1]);
            m.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: isPhone(el) ? 16 : 40, duration: 0 });
          }
        }
        setMapReady(true);
      });

      // A clicked point keeps its popup until the next click, so its link can be reached.
      let pinned = false;
      const hover = (layer: string, title: (props: Record<string, unknown>) => string) => {
        m.on("mousemove", layer, (e: MapMouseEvent & { features?: GeoJSON.Feature[] }) => {
          m.getCanvas().style.cursor = "pointer";
          const f = e.features?.[0];
          if (f && !pinned && !latest.current.pick.on) popup!.setLngLat(e.lngLat).setText(title(f.properties ?? {})).addTo(m);
        });
        m.on("mouseleave", layer, () => {
          m.getCanvas().style.cursor = "";
          if (!pinned) popup!.remove();
        });
      };
      hover("segments", (pr) => String(pr.title ?? ""));
      hover("events", (pr) => String(pr.title ?? ""));
      hover("meteo", (pr) => String(pr.title ?? ""));
      hover("rest", (pr) => String(pr.title ?? ""));
      hover("signs", (pr) => String(pr.title ?? ""));
      for (const id of ["chargers", "cameras", "trucks", "tolls", "ferries", "state-sites", "transit-lines", "transit-stops", "garages"]) hover(id, (pr) => String(pr.title ?? ""));
      const under = (at: { lng: number; lat: number }) => {
        // Metres in a pixel at this zoom and latitude (tiles of 512 px).
        const kmPerPx = (40075 * Math.cos((at.lat * Math.PI) / 180)) / (512 * 2 ** m.getZoom());
        return latest.current.pick.at({ lon: at.lng, lat: at.lat }, kmPerPx);
      };
      const ask = (at: { lng: number; lat: number }) => {
        const spot = under(at);
        if (!spot) return;
        pinned = true;
        const box = document.createElement("div");
        const name = document.createElement("strong");
        name.textContent = spot.title;
        box.append(name);
        if (spot.note) {
          const note = document.createElement("div");
          note.className = "muted small";
          note.textContent = spot.note;
          box.append(note);
        }
        const row = document.createElement("div");
        row.className = "pick-ends";
        for (const f of ["from", "to"] as const) {
          const b = document.createElement("button");
          b.textContent = latest.current.pick[f];
          b.className = `pick-${f}`;
          b.onclick = () => {
            pinned = false;
            popup!.remove();
            latest.current.pick.onSet(f, spot.place);
          };
          row.append(b);
        }
        box.append(row);
        popup!.setLngLat(at).setDOMContent(box).addTo(m);
      };
      // iPhones send no contextmenu, so a long press is timed here.
      let held = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let down = { x: 0, y: 0 };
      const letGo = () => clearTimeout(timer);
      const hold = (at: { lng: number; lat: number }) => {
        if (Date.now() - held < 1000) return;
        held = Date.now();
        ask(at);
      };
      m.on("touchstart", (e) => {
        letGo();
        if (e.points.length !== 1) return;
        down = e.point;
        timer = setTimeout(() => hold(e.lngLat), 550);
      });
      m.on("touchmove", (e) => Math.hypot(e.point.x - down.x, e.point.y - down.y) > 8 && letGo());
      m.on("touchend", letGo);
      m.on("touchcancel", letGo);
      m.on("contextmenu", (e) => hold(e.lngLat));
      m.on("click", (e) => {
        // The finger that asked is only now lifted.
        if (Date.now() - held < 700) return;
        pinned = false;
        popup!.remove();
        if (latest.current.pick.on) {
          const spot = under(e.lngLat);
          return spot ? latest.current.pick.onTap(spot.place) : undefined;
        }
        const { x, y } = e.point;
        const around = (d: number): [[number, number], [number, number]] => [[x - d, y - d], [x + d, y + d]];
        // Points lie on top of the road and are small: they win, with room for a finger.
        let point: ReturnType<MlMap["queryRenderedFeatures"]>[number] | undefined = m.queryRenderedFeatures(around(6), { layers: ["cameras", "tolls", "trucks", "chargers", "signs", "events", "rest", "meteo", "garages"] })[0];
        // A counter under the finger wins over a point beside it.
        if (latest.current.state && !m.queryRenderedFeatures(e.point, { layers: ["cameras", "events", "meteo"] }).length && m.queryRenderedFeatures(around(6), { layers: ["state-sites"] }).length) point = undefined;
        if (point?.layer.id === "events" && point.properties.segment) return latest.current.onSelect(String(point.properties.segment));
        if (point?.layer.id === "cameras") return latest.current.onCamera(String(point.properties.camera));
        if (point) {
          pinned = true;
          popup!.setLngLat(e.lngLat).setDOMContent(card(point.properties, latest.current.onLink)).addTo(m);
          return;
        }
        const state = latest.current.state;
        if (state?.transit) {
          const near = (d: number, layers: string[]) =>
            m
              .queryRenderedFeatures(around(d), { layers })
              .map((f) => ({ ref: String(f.properties.ref), title: String(f.properties.title), d: f.geometry.type === "Point" ? ((q) => Math.hypot(q.x - x, q.y - y))(m.project(f.geometry.coordinates as [number, number])) : Number(f.properties.on ? 0 : 1) }))
              .sort((a, b) => a.d - b.d)[0];
          const hit = near(18, ["transit-cities"]) ?? near(12, ["transit-stops"]) ?? near(8, ["transit-lines"]);
          return state.onSite(hit?.ref ?? state.transit.area);
        }
        if (state) {
          const site = m.queryRenderedFeatures(around(12), { layers: ["state-sites"] }).map((f) => ({ id: String(f.properties.id), d: ((q) => Math.hypot(q.x - x, q.y - y))(m.project((f.geometry as GeoJSON.Point).coordinates as [number, number])) })).sort((a, b) => a.d - b.d)[0];
          if (site) return state.onSite(site.id);
          const line = m.queryRenderedFeatures(around(8), { layers: ["state-roads"] })[0];
          const sails = m.queryRenderedFeatures(around(10), { layers: ["ferries"] }).filter((f) => Number(f.properties.opacity) >= 0.5)[0];
          if (sails && (state.ports || !line)) return state.onFerry(String(sails.properties.no));
          return line ? state.onRoad(String(line.properties.road)) : state.onSite(null);
        }
        const exact = m.queryRenderedFeatures(e.point, { layers: ["segments"] })[0];
        const near = exact ? [exact] : m.queryRenderedFeatures(around(14), { layers: ["segments"] });
        const best = near.map((f) => ({ id: String(f.properties.id), d: screenDistance(m, f.geometry, x, y) })).sort((p1, p2) => p1.d - p2.d)[0];
        latest.current.onSelect(best?.id ?? null);
      });
      m.on("moveend", () => {
        const c = m.getCenter();
        latest.current.onView({ lon: round(c.lng, 4), lat: round(c.lat, 4), zoom: round(m.getZoom(), 2), explicit: true });
      });
    });
    return () => {
      cancelled = true;
      popup?.remove();
      map.current?.remove();
      map.current = null;
      ready.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sync = () => {
    const m = map.current;
    if (!m || !ready.current) return;
    const q = latest.current;
    (m.getSource("segments") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: q.segments.map((s) => {
        const st = q.styles.get(s.id);
        return { type: "Feature", geometry: s.geometry, properties: { id: s.id, color: st?.color ?? "#9aa3ab", label: st?.label ?? "", title: st?.title ?? s.id, opacity: q.state ? 0.2 : (q.route ? !q.route.has(s.id) : q.road && q.road !== s.properties.road) ? 0.25 : 1 } };
      }),
    });
    (m.getSource("events") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: q.show.events
        ? q.events
            .filter((e) => e.position && e.endedAtUtc === null)
            .map((e) => ({
              type: "Feature",
              geometry: { type: "Point", coordinates: [e.position!.lon, e.position!.lat] },
              properties: { color: EVENT_COLORS[eventKind(e)] ?? "#7f8c8d", icon: e.type === "accident" ? "!" : eventKind(e) === "closure" ? "×" : e.type === "closure" ? "!" : e.type === "roadworks" ? "" : "i", from: q.state && !q.state.road && e.type === "roadworks" ? 7.5 : 0, title: q.eventTitle(e), segment: e.segmentIds[0] ?? "" },
            }))
        : [],
    });
    (m.getSource("meteo") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: q.show.meteo
        ? q.meteo.map((s) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.position.lon, s.position.lat] }, properties: { gust: s.windGustKmh ?? s.windSpeedKmh, icy: icy(s), title: q.meteoTitle(s) } }))
        : [],
    });
    (m.getSource("rest") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: q.show.rest ? q.restAreas.map((r) => ({ type: "Feature", geometry: { type: "Point", coordinates: [r.position.lon, r.position.lat] }, properties: { title: q.restTitle(r) } })) : [],
    });
    const points = (id: string, features: GeoJSON.Feature[]) => (m.getSource(id) as GeoJSONSource).setData({ type: "FeatureCollection", features });
    points("junctions", q.state ? [] : junctions(q.segments));
    const legs = q.route ? [...q.route].flatMap((id) => q.segments.find((s) => s.id === id) ?? []) : [];
    const end = (at: GeoJSON.Position | undefined, color: string): GeoJSON.Feature[] => (at ? [{ type: "Feature", geometry: { type: "Point", coordinates: at }, properties: { color } }] : []);
    // While an end is being chosen the junctions are the subject.
    m.setLayerZoomRange("junctions", q.pick.on ? 5 : 7.5, 24);
    m.setLayerZoomRange("junction-names", q.pick.on ? 8 : 8.5, 24);
    m.setPaintProperty("junctions", "circle-radius", ["interpolate", ["linear"], ["zoom"], 6, q.pick.on ? 2.2 : 1, 7.5, q.pick.on ? 4.5 : 1.5, 11, q.pick.on ? 8 : 4]);
    m.getCanvas().style.cursor = q.pick.on ? "crosshair" : "";
    points("ends", [...end(legs[0]?.geometry.coordinates[0] ?? q.pick.start ?? undefined, legs.length || q.pick.startIsFrom ? "#0b6b45" : "#1b2420"), ...end(legs.at(-1)?.geometry.coordinates.at(-1), "#1b2420")]);
    points(
      "signs",
      q.show.signs
        ? q.signs
            .filter((s) => s.lon !== null && s.lat !== null && signIcon(s) !== null)
            .map((s) => ({
              type: "Feature",
              geometry: { type: "Point", coordinates: [s.lon!, s.lat!] },
              properties: { icon: signIcon(s), from: signIcon(s) === "sign-slippery" ? 9.5 : 8, rank: signIcon(s) === "sign-closed" ? 0 : (s.limitKmh ?? 95), title: q.signTitle(s) },
            }))
        : [],
    );
    points("chargers", q.show.chargers ? q.chargers.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.position.lon, c.position.lat] }, properties: { title: q.restTitle(c) } })) : []);
    const point = (at: { lon: number; lat: number }, properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature => ({ type: "Feature", geometry: { type: "Point", coordinates: [at.lon, at.lat] }, properties });
    points("cameras", q.show.cameras ? q.cameras.map((c) => point(c, { title: q.cameraTitle(c), camera: c.id })) : []);
    points("watching", q.watching ? [point(q.watching, q.watching.looks ? { bearing: q.watching.looks.bearing } : {})] : []);
    points("trucks", q.show.trucks ? q.trucks.map((c) => point(c, { title: q.truckTitle(c) })) : []);
    points("tolls", q.show.tolls ? q.tolls.map((c) => ((l) => point(c, { title: q.tollTitle(c), href: l?.href, link: l?.text }))(q.tollLink(c))) : []);
    points("oldroad", q.oldRoad.map((coordinates) => ({ type: "Feature", geometry: { type: "LineString", coordinates }, properties: {} })));
    m.setLayoutProperty("segments-labels", "visibility", q.show.labels && !q.state ? "visible" : "none");
    const st = q.state;
    points("state-roads", Object.entries(st?.roads ?? {}).map(([road, coordinates]) => ({ type: "Feature", geometry: { type: "MultiLineString", coordinates }, properties: { road, opacity: st!.road && st!.road !== road ? 0.35 : 0.9 } })));
    points("ferries", (st?.ferries ?? []).map((f) => ({ type: "Feature", geometry: { type: "MultiLineString", coordinates: f.line }, properties: { no: f.no, title: f.title, opacity: f.opacity, on: f.on } })));
    // Names of ports tell more than numbers of counters, so they show from farther away.
    m.setLayerZoomRange("state-labels", st?.ports ? 7.3 : 9.5, 24);
    const tr = st?.transit ?? null;
    points("transit-lines", (tr?.lines ?? []).map((l) => ({ type: "Feature", geometry: { type: "MultiLineString", coordinates: l.line }, properties: { ref: l.ref, color: l.color, title: l.title, opacity: l.opacity, on: l.on } })));
    points("transit-stops", (tr?.stops ?? []).map((s) => point(s, { ref: s.ref, name: s.name, title: s.name })));
    points("transit-cities", (tr?.cities ?? []).map((s) => point(s, { ref: s.ref, name: s.name })));
    points("garages", q.garages.map((g) => point(g, { title: g.name })));
    points("bike-parking", (tr?.bikeParking ?? []).map(([lon, lat]) => point({ lon, lat }, {})));
    points("bike-lanes", tr?.bikeLanes.length ? [{ type: "Feature", geometry: { type: "MultiLineString", coordinates: tr.bikeLanes }, properties: {} }] : []);
    // Above the faded motorways, which would show through the dots.
    if (tr) for (const id of ["transit-stops", "transit-selected", "transit-names", "transit-cities", "transit-city-names"]) m.moveLayer(id);
    // A city has a thousand stops: from afar only its lines are drawn, or the stops of the chosen one.
    if (tr) m.setLayerZoomRange("transit-stops", tr.picked ? 8 : tr.area === "hz" ? 7 : 12.8, 24);
    m.setFilter("transit-selected", ["==", ["get", "ref"], (tr && st?.selectedSite) || ""]);
    points("state-works", (q.show.events ? (st?.works ?? []) : []).map((w) => ({ type: "Feature", geometry: { type: "LineString", coordinates: w.line }, properties: { color: EVENT_COLORS[w.type] } })));
    points("state-sites", (st?.sites ?? []).map((s) => point(s, { id: s.id, color: s.color, label: s.label, title: s.title, opacity: st!.road && st!.road !== s.road ? 0.3 : 1, rank: s.label ? 1 : 0 })));
    m.setLayoutProperty("state-labels", "visibility", q.show.labels ? "visible" : "none");
    m.setFilter("state-road", ["==", ["get", "road"], st?.road ?? ""]);
    m.setFilter("state-selected", ["==", ["get", "id"], st?.selectedSite ?? ""]);
    m.setFilter("segments-selected", ["==", ["get", "id"], q.selectedId ?? ""]);
  };

  useEffect(() => {
    if (map.current && ready.current) paintMap(map.current, dark);
  }, [dark]);

  useEffect(sync, [p.pick.on, p.pick.start, p.segments, p.styles, p.events, p.meteo, p.restAreas, p.signs, p.signTitle, p.chargers, p.cameras, p.cameraTitle, p.trucks, p.truckTitle, p.tolls, p.tollTitle, p.tollLink, p.oldRoad, p.state, p.road, p.route, p.garages, p.show, p.selectedId, p.watching, p.eventTitle, p.meteoTitle, p.restTitle]);

  // Bring a selected segment into the part of the map the panel does not cover.
  useEffect(() => {
    const m = map.current;
    if (!m || !p.selectedId) return;
    const s = p.segments.find((x) => x.id === p.selectedId);
    if (!s) return;
    const el = m.getContainer();
    keepClear(m);
    const pad = covered(el);
    const extra = isPhone(el) ? { top: 24, bottom: sheetRise(el) + 24, left: 40, right: 40 } : { top: 80, bottom: 80, left: 80, right: 80 };
    const padding = { top: pad.top + extra.top, bottom: pad.bottom + extra.bottom, left: pad.left + extra.left, right: pad.right + extra.right };
    const mid = s.geometry.coordinates[Math.floor(s.geometry.coordinates.length / 2)]!;
    const pt = m.project(mid);
    const visible = m.getZoom() >= 8 && pt.x > padding.left && pt.x < el.clientWidth - padding.right && pt.y > padding.top && pt.y < el.clientHeight - padding.bottom;
    if (visible) return;
    const xs = s.geometry.coordinates.map((c) => c[0]);
    const ys = s.geometry.coordinates.map((c) => c[1]);
    m.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: extra, maxZoom: 11, duration: 600 });
  }, [p.selectedId, p.segments, mapReady]);

  // Move to the chosen motorway or trip, unless a segment on it is already in focus.
  useEffect(() => {
    const m = map.current;
    if (!m || (!p.road && !p.route) || latest.current.selectedId) return;
    const all = p.segments.filter((x) => (p.route ? p.route.has(x.id) : x.properties.road === p.road)).flatMap((x) => x.geometry.coordinates);
    if (!all.length) return;
    const el = m.getContainer();
    keepClear(m);
    const xs = all.map((c) => c[0]);
    const ys = all.map((c) => c[1]);
    m.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: isPhone(el) ? { top: 20, bottom: sheetRise(el) + (p.route ? 65 : 20), left: 30, right: 30 } : 60, duration: 600 }); // a trip's delay and accidents come a moment later and raise the sheet
  }, [p.road, p.route, p.segments, mapReady]);

  // A chosen state road is shown whole; a counter or a notice comes into the part of the map in sight.
  const stateRoad = p.state?.road ?? null;
  useEffect(() => {
    const m = map.current;
    const all = stateRoad ? (latest.current.state?.roads[stateRoad] ?? []).flat() : [];
    if (!m || !mapReady || !all.length || latest.current.state?.selectedSite) return;
    const el = m.getContainer();
    keepClear(m);
    const xs = all.map((c) => c[0]);
    const ys = all.map((c) => c[1]);
    m.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: isPhone(el) ? { top: 20, bottom: sheetRise(el) + 20, left: 30, right: 30 } : 60, maxZoom: 13, duration: 600 });
  }, [stateRoad, mapReady]);
  // The coast, when the ferries are opened and nothing on it is chosen.
  const coast = !!p.state?.ports && !p.state.selectedSite && !p.state.ferries.some((f) => f.on);
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady || !coast) return;
    const el = m.getContainer();
    keepClear(m);
    m.fitBounds(COAST, { padding: isPhone(el) ? { top: 5, bottom: sheetRise(el) + 5, left: 10, right: 10 } : 30, duration: 600 });
  }, [coast, mapReady]);
  const sailing = p.state?.ferries.find((f) => f.on)?.no ?? null;
  const onlyOne = (p.state?.ferries.filter((f) => f.on).length ?? 0) === 1 && !p.state?.selectedSite;
  useEffect(() => {
    const m = map.current;
    const all = latest.current.state?.ferries.find((f) => f.no === sailing)?.line.flat() ?? [];
    if (!m || !mapReady || !onlyOne || !all.length) return;
    const el = m.getContainer();
    keepClear(m);
    const xs = all.map((c) => c[0]);
    const ys = all.map((c) => c[1]);
    m.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: isPhone(el) ? { top: 30, bottom: sheetRise(el) + 30, left: 40, right: 40 } : 90, maxZoom: 12.5, duration: 600 });
  }, [sailing, onlyOne, mapReady]);
  // An operator, one of its lines, or the whole country.
  const area = p.state?.transit ? (p.state.transit.picked ?? p.state.transit.area ?? "all") : null;
  const areaLoaded = !!p.state?.transit && p.state.transit.lines.length + p.state.transit.cities.length > 0;
  useEffect(() => {
    const m = map.current;
    const tr = latest.current.state?.transit;
    if (!m || !mapReady || !area || !tr || !areaLoaded) return;
    if (tr.stops.some((s) => s.ref === latest.current.state?.selectedSite)) return;
    const all = tr.picked ? (tr.lines.find((l) => l.ref === tr.picked)?.line.flat() ?? []) : tr.area && tr.area !== "hz" ? middle(tr.stops) : tr.lines.length ? tr.lines.flatMap((l) => l.line.flat()) : tr.cities.map((c): [number, number] => [c.lon, c.lat]);
    if (!all.length) return;
    const el = m.getContainer();
    keepClear(m);
    const xs = all.map((c) => c[0]);
    const ys = all.map((c) => c[1]);
    m.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: isPhone(el) ? { top: 20, bottom: sheetRise(el) + 20, left: 25, right: 25 } : 50, maxZoom: 14, duration: 600 });
  }, [area, areaLoaded, mapReady]);
  const siteId = p.state?.selectedSite ?? null;
  const focus = p.state?.focus ?? null;
  // What was said about a notice goes away with it.
  useEffect(() => () => void (focus && note.current?.remove()), [focus]);
  useEffect(() => {
    const m = map.current;
    const at = focus ?? latest.current.state?.sites.find((s) => s.id === siteId) ?? latest.current.state?.transit?.stops.find((s) => s.ref === siteId);
    if (!m || !mapReady || !at) return;
    if (focus?.title) note.current?.setLngLat([focus.lon, focus.lat]).setText(focus.title).addTo(m);
    const el = m.getContainer();
    keepClear(m);
    const pad = covered(el);
    const bottom = pad.bottom + (isPhone(el) ? sheetRise(el) : 0);
    const pt = m.project([at.lon, at.lat]);
    const close = latest.current.state?.transit ? STOP_ZOOM : SITE_ZOOM;
    if (m.getZoom() >= close && pt.x > pad.left + 40 && pt.x < el.clientWidth - pad.right - 40 && pt.y > pad.top + 40 && pt.y < el.clientHeight - bottom - 40) return;
    m.easeTo({ center: [at.lon, at.lat], zoom: Math.max(m.getZoom(), close), offset: [0, (pad.bottom - bottom) / 2], duration: 600 });
  }, [siteId, focus, areaLoaded, mapReady]);

  const { layersLabel } = p;
  const hasLayers = p.onLayers !== null;
  useEffect(() => {
    const b = box.current?.querySelector<HTMLButtonElement>(".layers-ctrl button");
    if (!b) return;
    b.title = layersLabel;
    b.setAttribute("aria-label", layersLabel);
    b.parentElement!.hidden = !hasLayers;
  }, [layersLabel, hasLayers, mapReady]);

  // The picture takes a corner of the map; the camera moves to the middle of what is left.
  const watchingId = p.watching?.id ?? null;
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady) return;
    keepClear(m);
    const c = latest.current.watching;
    if (c) m.easeTo({ center: [c.lon, c.lat], zoom: Math.max(m.getZoom(), WATCH_ZOOM), duration: 600 });
  }, [watchingId, mapReady]);

  return (
    <>
      <div ref={box} className="map" role="application" aria-label={p.label} />
      {!mapReady && <RoadLoader />}
    </>
  );
}

const WATCH_ZOOM = 11.5;
const SITE_ZOOM = 9.5;
const STOP_ZOOM = 14.5;
/** The city itself: the middle of the stops, without the villages at the ends of the lines. */
function middle(stops: { lon: number; lat: number }[]): [number, number][] {
  // Trams stay in the city; buses go far out.
  const edge = stops.length < 400 ? 0.08 : 0.2;
  const cut = (v: number[]) => ((s) => [s[Math.floor(s.length * edge)]!, s[Math.floor(s.length * (1 - edge))]!] as const)(v.sort((a, b) => a - b));
  if (!stops.length) return [];
  const [x0, x1] = cut(stops.map((s) => s.lon));
  const [y0, y1] = cut(stops.map((s) => s.lat));
  return [[x0, y0], [x1, y1]];
}
/** The map lies behind the search field and the bottom sheet on phones. */
const isPhone = (el: HTMLElement) => el.ownerDocument.defaultView!.matchMedia("(max-width: 760px)").matches;

type Insets = { top: number; bottom: number; left: number; right: number };
/** Parts of the map under the search field, the sheet at its lowest and the camera picture. */
function covered(el: HTMLElement): Insets {
  const box = el.getBoundingClientRect();
  const home = el.parentElement!;
  const camera = document.querySelector(".viewer.docked")?.getBoundingClientRect();
  if (!isPhone(el)) return { top: 0, bottom: 0, left: 0, right: camera ? Math.max(0, Math.round(box.right - camera.left)) : 0 };
  const top = Math.max(0, ...[...home.querySelectorAll(":scope > .search, :scope > .road-bar")].map((x) => x.getBoundingClientRect().bottom - box.top));
  const bottom = camera ? box.bottom - camera.top : (peekHeight(home) ?? 100);
  return { top: Math.round(top), bottom: Math.round(bottom), left: 0, right: 0 };
}
/** Measured now: the sheet's own variable follows only after the next effect. */
function peekHeight(home: HTMLElement): number | null {
  const sheet = home.querySelector<HTMLElement>(".side");
  const peek = sheet?.querySelector("[data-peek]");
  return peek ? peek.getBoundingClientRect().bottom - sheet!.getBoundingClientRect().top : null;
}
/** How much higher than at its lowest the sheet stands when it is half open (useSheet hides 42 % of it). */
function sheetRise(el: HTMLElement): number {
  const sheet = el.parentElement!.querySelector<HTMLElement>(".side");
  return sheet && sheet.dataset.snap !== "peek" ? Math.max(0, Math.round(sheet.offsetHeight * 0.58) - covered(el).bottom) : 0;
}
/** Makes the uncovered part the map's own middle (zoom, location, links) without moving the picture. */
function keepClear(m: MlMap) {
  const el = m.getContainer();
  const next = covered(el);
  const old = m.getPadding();
  if ((["top", "bottom", "left", "right"] as const).every((k) => Math.abs((old[k] ?? 0) - next[k]) < 1)) return;
  const center = m.unproject([(next.left + el.clientWidth - next.right) / 2, (next.top + el.clientHeight - next.bottom) / 2]);
  m.jumpTo({ center, padding: next });
}
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** The part of the map the camera sees, pointing north; the layer turns it. */
function drawView(): ImageData {
  const c = document.createElement("canvas");
  c.width = c.height = 450;
  const g = c.getContext("2d")!;
  g.translate(225, 225);
  const fade = g.createRadialGradient(0, 0, 50, 0, 0, 220);
  fade.addColorStop(0, "rgba(11, 107, 69, 0.8)");
  fade.addColorStop(1, "rgba(11, 107, 69, 0.12)");
  g.fillStyle = fade;
  g.beginPath();
  g.moveTo(0, 0);
  g.arc(0, 0, 220, -Math.PI / 2 - 0.42, -Math.PI / 2 + 0.42);
  g.fill();
  return g.getImageData(0, 0, 450, 450);
}

/** What a tapped point says; toll stations bring a link. */
function card(p: GeoJSON.GeoJsonProperties, onLink: (href: string) => void): HTMLElement {
  const el = document.createElement("div");
  el.append(String(p?.title ?? ""));
  if (p?.href) {
    const a = document.createElement("a");
    a.href = String(p.href);
    a.textContent = String(p.link);
    a.onclick = (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      onLink(a.pathname + a.search);
    };
    el.append(a);
  }
  return el;
}

const LIMITS = [40, 50, 60, 70, 80, 90, 100, 110, 120, 130];
const ICON_PX = 66; // 22 px at 3x

function draw(paint: (c: CanvasRenderingContext2D) => void): ImageData {
  const el = document.createElement("canvas");
  el.width = el.height = ICON_PX;
  const c = el.getContext("2d")!;
  c.lineJoin = "round";
  paint(c);
  return c.getImageData(0, 0, ICON_PX, ICON_PX);
}

const drawLimit = (kmh: number) =>
  draw((c) => {
    c.beginPath();
    c.arc(33, 33, 26, 0, Math.PI * 2);
    c.fillStyle = "#fff";
    c.fill();
    c.lineWidth = 9;
    c.strokeStyle = "#c8201a";
    c.stroke();
    c.fillStyle = "#1b2420";
    c.font = `600 ${kmh >= 100 ? 23 : 28}px Barlow, sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(String(kmh), 33, 35);
  });

/** Truck-only signs stay in the list: they say nothing to most drivers. */
function signIcon(s: SignSpot): string | null {
  if (s.kinds.includes("laneClosed")) return "sign-closed";
  if (s.limitKmh !== null && LIMITS.includes(s.limitKmh)) return `limit-${s.limitKmh}`;
  if (s.message || s.kinds.some((k) => k !== "slippery" && !k.startsWith("trucks"))) return "sign-warning";
  return s.kinds.includes("slippery") ? "sign-slippery" : null;
}

const drawClosed = () =>
  draw((c) => {
    c.beginPath();
    c.roundRect(9, 9, 48, 48, 8);
    c.fillStyle = "#1b2420";
    c.fill();
    c.lineWidth = 8;
    c.lineCap = "round";
    c.strokeStyle = "#ff5a4f";
    c.beginPath();
    c.moveTo(22, 22);
    c.lineTo(44, 44);
    c.moveTo(44, 22);
    c.lineTo(22, 44);
    c.stroke();
  });

const drawTriangle = (glyph: "!" | "drop") =>
  draw((c) => {
    c.beginPath();
    c.moveTo(33, 9);
    c.lineTo(59, 55);
    c.lineTo(7, 55);
    c.closePath();
    c.fillStyle = "#fff";
    c.fill();
    c.lineWidth = 7;
    c.strokeStyle = "#c8201a";
    c.stroke();
    c.fillStyle = "#1b2420";
    if (glyph === "!") {
      c.fillRect(30.5, 26, 5, 14);
      c.fillRect(30.5, 43, 5, 5);
      return;
    }
    c.fillStyle = "#2a6fb0";
    c.beginPath();
    c.moveTo(33, 24);
    c.bezierCurveTo(47, 42, 41, 49, 33, 49);
    c.bezierCurveTo(25, 49, 19, 42, 33, 24);
    c.fill();
  });

/** A striped barrier; the circle around it belongs to the layer below. */
const drawWorks = () =>
  draw((c) => {
    c.fillStyle = "#b45f06";
    c.fillRect(15, 30, 5, 22);
    c.fillRect(46, 30, 5, 22);
    c.fillRect(9, 18, 48, 17);
    c.fillStyle = "#fff";
    for (const x of [17, 31, 45]) {
      c.beginPath();
      c.moveTo(x, 21);
      c.lineTo(x + 7, 21);
      c.lineTo(x + 1, 32);
      c.lineTo(x - 6, 32);
      c.fill();
    }
  });

const drawCharger = () =>
  draw((c) => {
    c.beginPath();
    c.arc(33, 33, 27, 0, Math.PI * 2);
    c.fillStyle = "#0b6b45";
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = "#fff";
    c.stroke();
    c.beginPath();
    for (const [x, y] of [[37, 14], [20, 37], [32, 37], [29, 53], [46, 29], [34, 29]] as const) c.lineTo(x, y);
    c.closePath();
    c.fillStyle = "#fff";
    c.fill();
  });

const drawCamera = () =>
  draw((c) => {
    c.beginPath();
    c.roundRect(6, 12, 54, 42, 11);
    c.fillStyle = "#1b2420";
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = "#fff";
    c.stroke();
    c.fillStyle = "#fff";
    c.beginPath();
    c.roundRect(15, 23, 23, 20, 4);
    c.fill();
    c.beginPath();
    c.moveTo(41, 31);
    c.lineTo(51, 24);
    c.lineTo(51, 42);
    c.lineTo(41, 35);
    c.fill();
  });

const drawLetter = (letter: string, back: string, front: string, radius: number) =>
  draw((c) => {
    c.beginPath();
    c.roundRect(8, 8, 50, 50, radius);
    c.fillStyle = back;
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = back === "#fff" ? front : "#fff";
    c.stroke();
    c.fillStyle = front;
    c.font = "600 36px Barlow, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(letter, 33, 35);
  });

function screenDistance(m: MlMap, g: GeoJSON.Geometry, x: number, y: number): number {
  const lines = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
  let best = Infinity;
  for (const line of lines) {
    const pts = line.map((c) => m.project([c[0]!, c[1]!]));
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1]!, pts[i]!];
      const len = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      const k = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / len));
      best = Math.min(best, Math.hypot(x - a.x - k * (b.x - a.x), y - a.y - k * (b.y - a.y)));
    }
  }
  return best;
}

/** One point per junction name; where motorways meet, both use the same name. */
function junctions(segments: Segment[]): GeoJSON.Feature[] {
  const seen = new Map<string, GeoJSON.Feature>();
  for (const s of segments) {
    const line = s.geometry.coordinates;
    for (const [name, at] of [
      [s.properties.fromJunction, line[0]!],
      [s.properties.toJunction, line.at(-1)!],
    ] as const) {
      if (!seen.has(name)) seen.set(name, { type: "Feature", geometry: { type: "Point", coordinates: at }, properties: { name: titleCase(name) } });
    }
  }
  return [...seen.values()];
}
