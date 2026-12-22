"use client";
import type * as GeoJSON from "geojson";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, MapMouseEvent, Popup as MlPopup } from "maplibre-gl";
import type { MeteoStation, PublicEvent, RestArea } from "@puls/shared";
import type { Segment } from "../lib/data";

export type SegmentStyle = { color: string; label: string; title: string };
export type View = { lon: number; lat: number; zoom: number; explicit?: boolean };

type Props = {
  segments: Segment[];
  styles: Map<string, SegmentStyle>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  events: PublicEvent[];
  eventTitle: (e: PublicEvent) => string;
  meteo: MeteoStation[];
  meteoTitle: (s: MeteoStation) => string;
  restAreas: RestArea[];
  restTitle: (r: RestArea) => string;
  show: { events: boolean; meteo: boolean; rest: boolean; labels: boolean };
  view: View;
  onView: (v: View) => void;
};

const STYLE_URL = process.env.NEXT_PUBLIC_MAP_STYLE ?? "https://tiles.openfreemap.org/styles/positron";
const EVENT_COLORS: Record<string, string> = { accident: "#b3261e", closure: "#1b2420", roadworks: "#b45f06", weather: "#2b6cb0", other: "#5f6b66" };

type FC = GeoJSON.FeatureCollection;

export function MapView(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const ready = useRef(false);
  const [mapReady, setMapReady] = useState(false);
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
      // Fingers pinch; buttons are for mice.
      if (matchMedia("(pointer: fine)").matches) m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      m.addControl(new ml.GeolocateControl({ trackUserLocation: false }), "top-right");
      popup = new ml.Popup({ closeButton: false, closeOnClick: false, maxWidth: "260px", className: "hover-popup" });

      m.on("load", () => {
        const empty: FC = { type: "FeatureCollection", features: [] };
        m.addSource("segments", { type: "geojson", data: empty, promoteId: "id" });
        m.addSource("events", { type: "geojson", data: empty });
        m.addSource("meteo", { type: "geojson", data: empty });
        m.addSource("rest", { type: "geojson", data: empty });
        // Each direction is drawn on its right-hand side of the road (driving on the right).
        const offset = ["interpolate", ["exponential", 1.5], ["zoom"], 6, 1.2, 10, 3, 14, 7] as unknown as number;
        const ramp = (extra: number) => ["interpolate", ["exponential", 1.5], ["zoom"], 6, 2 + extra, 10, 4 + extra, 14, 8 + extra] as unknown as number;
        const width = ramp(0);
        m.addLayer({ id: "segments-casing", type: "line", source: "segments", layout: { "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": ramp(2), "line-offset": offset } });
        m.addLayer({
          id: "segments-selected",
          type: "line",
          source: "segments",
          filter: ["==", ["get", "id"], ""],
          layout: { "line-cap": "round" },
          paint: { "line-color": "#111", "line-width": ramp(4), "line-offset": offset, "line-opacity": 0.85 },
        });
        m.addLayer({ id: "segments", type: "line", source: "segments", layout: { "line-cap": "round" }, paint: { "line-color": ["get", "color"], "line-width": width, "line-offset": offset } });
        m.addLayer({
          id: "segments-labels",
          type: "symbol",
          source: "segments",
          minzoom: 8.5,
          layout: { "symbol-placement": "line", "text-field": ["get", "label"], "text-size": 11, "text-offset": [0, 1.1], "symbol-spacing": 400, "text-font": ["Noto Sans Regular"] },
          paint: { "text-color": "#1d2730", "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
        });
        m.addLayer({ id: "rest", type: "circle", source: "rest", minzoom: 8, paint: { "circle-radius": 4, "circle-color": "#ffffff", "circle-stroke-color": "#2e7d32", "circle-stroke-width": 2 } });
        m.addLayer({
          id: "meteo",
          type: "circle",
          source: "meteo",
          paint: {
            "circle-radius": ["interpolate", ["linear"], ["coalesce", ["get", "gust"], 0], 0, 4, 60, 8, 100, 12],
            "circle-color": ["step", ["coalesce", ["get", "gust"], 0], "#b3d4e6", 40, "#5dade2", 70, "#8e44ad", 100, "#5b2c6f"],
            "circle-opacity": 0.85,
            "circle-stroke-color": "#fff",
            "circle-stroke-width": 1,
          },
        });
        m.addLayer({
          id: "events",
          type: "circle",
          source: "events",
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
        ready.current = true;
        sync();
        // Credits are readable at first, then fold into the (i) button on phones.
        if (isPhone(m.getContainer())) setTimeout(() => m.getContainer().querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show"), 5000);
        if (!latest.current.view.explicit) {
          const el = m.getContainer();
          const all = latest.current.segments.flatMap((x) => x.geometry.coordinates);
          if (all.length) {
            const xs = all.map((c) => c[0]);
            const ys = all.map((c) => c[1]);
            m.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: isPhone(el) ? { top: 84, bottom: 230, left: 16, right: 16 } : 40, duration: 0 });
          }
        }
        setMapReady(true);
      });

      const hover = (layer: string, title: (props: Record<string, unknown>) => string) => {
        m.on("mousemove", layer, (e: MapMouseEvent & { features?: GeoJSON.Feature[] }) => {
          m.getCanvas().style.cursor = "pointer";
          const f = e.features?.[0];
          if (f) popup!.setLngLat(e.lngLat).setText(title(f.properties ?? {})).addTo(m);
        });
        m.on("mouseleave", layer, () => {
          m.getCanvas().style.cursor = "";
          popup!.remove();
        });
      };
      hover("segments", (pr) => String(pr.title ?? ""));
      hover("events", (pr) => String(pr.title ?? ""));
      hover("meteo", (pr) => String(pr.title ?? ""));
      hover("rest", (pr) => String(pr.title ?? ""));
      m.on("click", (e) => {
        const hit = m.queryRenderedFeatures(e.point, { layers: ["segments", "events"] });
        const seg = hit.find((f) => f.layer.id === "segments");
        const ev = hit.find((f) => f.layer.id === "events");
        if (seg) latest.current.onSelect(String(seg.properties.id));
        else if (ev && ev.properties.segment) latest.current.onSelect(String(ev.properties.segment));
        else if (!hit.length) latest.current.onSelect(null);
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
        return { type: "Feature", geometry: s.geometry, properties: { id: s.id, color: st?.color ?? "#9aa3ab", label: st?.label ?? "", title: st?.title ?? s.id } };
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
              properties: { color: EVENT_COLORS[e.type] ?? "#7f8c8d", icon: e.type === "accident" ? "!" : e.type === "closure" ? "×" : e.type === "roadworks" ? "⚒" : "i", title: q.eventTitle(e), segment: e.segmentIds[0] ?? "" },
            }))
        : [],
    });
    (m.getSource("meteo") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: q.show.meteo
        ? q.meteo.map((s) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.position.lon, s.position.lat] }, properties: { gust: s.windGustKmh ?? s.windSpeedKmh, title: q.meteoTitle(s) } }))
        : [],
    });
    (m.getSource("rest") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: q.show.rest ? q.restAreas.map((r) => ({ type: "Feature", geometry: { type: "Point", coordinates: [r.position.lon, r.position.lat] }, properties: { title: q.restTitle(r) } })) : [],
    });
    m.setLayoutProperty("segments-labels", "visibility", q.show.labels ? "visible" : "none");
    m.setFilter("segments-selected", ["==", ["get", "id"], q.selectedId ?? ""]);
  };

  useEffect(sync, [p.segments, p.styles, p.events, p.meteo, p.restAreas, p.show, p.selectedId, p.eventTitle, p.meteoTitle, p.restTitle]);

  // Bring a selected segment into the part of the map the panel does not cover.
  useEffect(() => {
    const m = map.current;
    if (!m || !p.selectedId) return;
    const s = p.segments.find((x) => x.id === p.selectedId);
    if (!s) return;
    const el = m.getContainer();
    const padding = isPhone(el) ? { top: 90, bottom: Math.round(el.clientHeight * 0.55), left: 40, right: 40 } : { top: 80, bottom: 80, left: 80, right: 80 };
    const mid = s.geometry.coordinates[Math.floor(s.geometry.coordinates.length / 2)]!;
    const pt = m.project(mid);
    const visible = m.getZoom() >= 8 && pt.x > padding.left && pt.x < el.clientWidth - padding.right && pt.y > padding.top && pt.y < el.clientHeight - padding.bottom;
    if (visible) return;
    const xs = s.geometry.coordinates.map((c) => c[0]);
    const ys = s.geometry.coordinates.map((c) => c[1]);
    m.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding, maxZoom: 11, duration: 600 });
  }, [p.selectedId, p.segments, mapReady]);

  return <div ref={box} className="map" role="application" aria-label="Karta autocesta" />;
}

/** The map lies behind the search field and the bottom sheet on phones. */
const isPhone = (el: HTMLElement) => el.ownerDocument.defaultView!.matchMedia("(max-width: 760px)").matches;
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
