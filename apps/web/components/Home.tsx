"use client";

import { Bone, RoadLoader, RowBones } from "./Skeleton";
import { writeUrl } from "../lib/url";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type FerryFile, addDays, localParts, type Camera, type DayFile, type NowFile, type PublicEvent, type RestAreasFile } from "@puls/shared";
import { camerasOn, load, type Places, type Segment, type TollStation, type TruckPark } from "../lib/data";
import { date, dayMonth, duration, minutes, num, pct, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { loadLive, type Live } from "../lib/live";
import { icy, loadSigns, loadWeather, weatherFor, type Signs, type SignSpot, type Weather } from "../lib/conditions";
import { buildRoads, opposite } from "../lib/roads";
import { placeAt, buildPlaces, findRoute, loadTravel, placeNamed, routeTime, type Place, type Travel } from "../lib/route";
import { eventKind } from "../lib/events";
import { colorFor, METRICS, NO_DATA, SCALES, valueOf, type Metric } from "../lib/scale";
import { asCamera, asEvent, asWeather, isState, loadState, nearest, stateColour, type StateData, type StateMetric } from "../lib/stateroads";
import { useTrips } from "../lib/trips";
import { useSheet } from "../lib/useSheet";
import { cameraDirection } from "./Cameras";
import { CameraViewer } from "./CameraViewer";
import { Icon } from "./Icons";
import { MapView, type SegmentStyle, type StateLayer, type View } from "./MapView";
import { useOldRoad } from "./OldRoad";
import { facilityList, Panel, segmentName, stationName, titleCase, truckFacilities } from "./Panel";
import { DELAY_MIN_S, RoutePanel } from "./RoutePanel";
import { RoutePlanner, type Field } from "./RoutePlanner";
import { distanceKm } from "../lib/conditions";
import { FERRIES, isFerries, lineId, lineName, offMotorway, snapFor } from "../lib/ferries";
import { TransitPanel } from "./TransitPanel";
import { isTransit } from "../lib/transit";
import { useGarages, useTransit } from "../lib/useTransit";
import { Layers, type LayerGroup } from "./Layers";
import { useStored } from "../lib/stored";
import { FerryPanel } from "./FerryPanel";
import { SitePanel, siteName, StatePanel, type StateLayers } from "./StatePanel";
import { RoadPicker, RoadStrip } from "./RoadPicker";

const DEFAULT_VIEW: View = { lon: 16.0, lat: 44.6, zoom: 6.4 };
/** The live feed normally trails by a few minutes. */
const LIVE_LATE_MS = 30 * 60_000;
const LIST_ROWS = 6;
const NO_ROADS: StateLayer["roads"] = {};
const NO_WEATHER: Weather[] = [];
const NO_CAMERAS: Camera[] = [];
const PORT_AREA_KM = 3;
/** Said when the junction is not where the finger was. */
const PICK_FAR_KM = 5;
const NO_SPOTS: SignSpot[] = [];
const NO_LINES: [number, number][][] = [];
const TRUCK_NEEDS = ["fence", "shower", "food", "hotel", "fuel"] as const;
const SHOW = { cameras: true, trucks: false, tolls: false, events: true, signs: true, chargers: false, meteo: false, rest: false, labels: true };
const STATE_SHOW: StateLayers = { closures: true, roadworks: true, cameras: true, meteo: false, labels: true };
const TYPES_SHOW = { accident: true, closure: true, roadworks: true, weather: false, other: false };
const EVENT_TYPES = ["accident", "closure", "roadworks", "weather", "other"] as const;

type Slider = { date: string; index: number; playing: boolean } | null;

function readUrl() {
  const q = new URLSearchParams(location.search);
  const v = q.get("v")?.split(",").map(Number);
  return {
    selected: q.get("s"),
    road: q.get("r"),
    site: q.get("b"),
    metric: (METRICS as string[]).includes(q.get("m") ?? "") ? (q.get("m") as Metric) : "speed",
    view: v && v.length === 3 && v.every((x) => Number.isFinite(x)) ? { lon: v[0]!, lat: v[1]!, zoom: v[2]!, explicit: true } : DEFAULT_VIEW,
  };
}

export function Home({ away }: { away: boolean }) {
  const { t, lang } = useLang();
  const router = useRouter();
  const [network, setNetwork] = useState<Segment[] | null | undefined>(undefined);
  const [now, setNow] = useState<NowFile | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [rest, setRest] = useState<RestAreasFile | null>(null);
  const [metric, setMetric] = useState<Metric>("speed");
  const [road, setRoad] = useState<string | null>(null);
  // State roads: chosen like a motorway ("D" for all, "D8" for one), with their own counters and layers.
  const onFerries = isFerries(road);
  const onTransit = isTransit(road);
  const inState = offMotorway(road);
  const [ferries, setFerries] = useState<FerryFile | null | undefined>(undefined);
  const [state, setState] = useState<StateData | null | undefined>(undefined);
  const [stateMetric, setStateMetric] = useState<StateMetric>("speed");
  const [site, setSite] = useState<string | null>(null);
  const transit = useTransit(onTransit, site);
  const [cityOn, setCityOn] = useStored("layers-city", { garages: false });
  const garages = useGarages(cityOn.garages && !onTransit && !onFerries);
  const [focus, setFocus] = useState<{ lon: number; lat: number; title: string } | null>(null);
  const [stateShow, setStateShow] = useStored<StateLayers>("layers-state", STATE_SHOW);
  const [signs, setSigns] = useState<Signs | null>(null);
  const [weather, setWeather] = useState<Weather[]>([]);
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [travel, setTravel] = useState<Map<string, Travel>>(new Map());
  const trip = from !== null && to !== null;
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [show, setShow] = useStored("layers", SHOW);
  const [layersOpen, setLayersOpen] = useState(false);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [viewing, setViewing] = useState<Camera[] | null>(null);
  const [viewingId, setViewingId] = useState("");
  const watching = useMemo(() => viewing?.find((c) => c.id === viewingId) ?? null, [viewing, viewingId]);
  const [fixed, setFixed] = useState<Places>({ trucks: [], tolls: [] });
  const [needs, setNeeds] = useState<Set<string>>(new Set());
  const [typesOn, setTypesOn] = useStored("layers-events", TYPES_SHOW);
  const types = useMemo(() => new Set(EVENT_TYPES.filter((ty) => typesOn[ty])), [typesOn]);
  const [slider, setSlider] = useState<Slider>(null);
  const [day, setDay] = useState<DayFile | null>(null);
  const [allEvents, setAllEvents] = useState(false);
  const side = useRef<HTMLElement>(null);
  const sheet = useSheet(side, `${selected}|${trip}|${inState}|${site}`);
  const select = useCallback(
    (id: string | null) => {
      setSelected(id);
      // On phones the picture stands where the panel opens.
      if (id && matchMedia("(max-width: 760px)").matches) setViewing(null);
      // Its main figures stay in sight at the bottom, the map keeps the rest.
      sheet.setSnap(!id && road ? "half" : "peek");
    },
    [sheet.setSnap, road],
  );

  useEffect(() => {
    const u = readUrl();
    setMetric(u.metric);
    setSelected(u.selected);
    setRoad(u.road);
    if (offMotorway(u.road)) setSite(u.site);
    if (u.road) sheet.setSnap(u.selected ? "peek" : snapFor(u.road, offMotorway(u.road) ? u.site : null));
    setView(u.view);
    load.network().then((n) => setNetwork(n ? n.features.filter((f) => !f.properties.composite) : null));
    load.restAreas().then(setRest);
    load.cameras().then((c) => setCameras(c?.cameras ?? []));
    load.places().then(setFixed);
  }, [sheet.setSnap]);

  // Hourly statistics and the live feed refresh every 5 minutes while the map is in view.
  const ticked = useRef(0);
  useEffect(() => {
    if (!network || away) return;
    const tick = () => {
      ticked.current = Date.now();
      load.now(true).then(setNow);
      loadLive(network).then(setLive);
      loadSigns().then(setSigns);
      loadTravel(network).then(setTravel);
      load.meteo().then((m) => loadWeather(m?.stations ?? [])).then(setWeather);
    };
    if (Date.now() - ticked.current > 60_000) tick();
    const id = setInterval(tick, 5 * 60_000);
    return () => clearInterval(id);
  }, [network, away]);

  useEffect(() => {
    if (!inState || onTransit || away) return;
    void load.ferries().then(setFerries);
    const tick = () => void loadState().then(setState);
    tick();
    const id = setInterval(tick, 5 * 60_000);
    return () => clearInterval(id);
  }, [inState, onTransit, away]);

  const places = useMemo(() => buildPlaces(network ?? [], titleCase), [network]);
  // Leaving puts the map to rest; a link back can name a segment, a motorway or a trip, otherwise all stays as it was.
  const wasAway = useRef(away);
  useEffect(() => {
    if (wasAway.current === away) return;
    wasAway.current = away;
    if (away) {
      setViewing(null);
      setSlider((s) => s && { ...s, playing: false });
      return;
    }
    const q = new URLSearchParams(location.search);
    if (!["s", "r", "od", "do"].some((k) => q.has(k))) return;
    const a = placeNamed(places, q.get("od"));
    const b = placeNamed(places, q.get("do"));
    setFrom(a && b ? a : null);
    setTo(a && b ? b : null);
    setSelected(q.get("s"));
    setRoad(a && b ? null : q.get("r"));
    setSite(offMotorway(q.get("r")) ? q.get("b") : null);
    sheet.setSnap(q.get("s") || (a && b) ? "peek" : snapFor(q.get("r"), q.get("b")));
  }, [away, places, sheet.setSnap]);

  const tripRead = useRef(false);
  // URL keeps segment, metric and map position, so links can be shared.
  useEffect(() => {
    if (!view || away) return;
    const u = new URL(location.href);
    if (!view.explicit) return;
    // A trip in the link waits for the network; until then it must not be wiped.
    if (!tripRead.current && u.searchParams.has("od")) return;
    selected ? u.searchParams.set("s", selected) : u.searchParams.delete("s");
    road ? u.searchParams.set("r", road) : u.searchParams.delete("r");
    inState && site ? u.searchParams.set("b", site) : u.searchParams.delete("b");
    trip ? u.searchParams.set("od", from.name) : u.searchParams.delete("od");
    trip ? u.searchParams.set("do", to.name) : u.searchParams.delete("do");
    metric !== "speed" ? u.searchParams.set("m", metric) : u.searchParams.delete("m");
    u.searchParams.set("v", `${view.lon},${view.lat},${view.zoom}`);
    writeUrl(u);
  }, [selected, road, inState, site, trip, from, to, metric, view, away]);

  useEffect(() => {
    if (away) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (pickingRef.current) setPicking(null);
      else if (viewing) setViewing(null);
      else if (inState) setSite(null);
      else select(null);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [select, viewing, away, inState]);

  // Time slider: load the chosen day and animate.
  useEffect(() => {
    if (!slider) return setDay(null);
    load.day(slider.date).then(setDay);
  }, [slider?.date]);
  // A day in progress has no hours after now.
  const lastIndex = useMemo(() => {
    if (!day) return 0;
    let last = 0;
    for (const row of Object.values(day.vph)) for (let i = row.length - 1; i > last; i--) if (row[i] !== null) last = i;
    return last;
  }, [day]);
  useEffect(() => {
    if (!slider?.playing || !day) return;
    const id = setInterval(() => setSlider((s) => (s ? { ...s, index: (s.index + 1) % (lastIndex + 1) } : s)), 900);
    return () => clearInterval(id);
  }, [slider?.playing, day, lastIndex]);

  const events = useMemo(() => (now?.events ?? []).filter((e) => types.has(e.type)), [now, types]);
  const sliderHour = slider && day ? day.hoursUtc[Math.min(slider.index, day.hoursUtc.length - 1)] ?? null : null;
  const effMetric: Metric = slider && (metric === "dev" || metric === "delay") ? "vph" : metric;

  const values = useMemo(() => {
    const m = new Map<string, number | null>();
    for (const s of network ?? []) {
      let v: number | null;
      if (slider && day) {
        const arr = effMetric === "speed" ? day.speed[s.id] : day.vph[s.id];
        v = arr?.[slider.index] ?? null;
      } else {
        const base = now?.segments[s.id];
        const lv = live?.segments.get(s.id);
        const merged = base ? { ...base, ...(lv && effMetric !== "dev" ? { vph: lv.vph ?? base.vph, speed: lv.speed ?? base.speed } : {}) } : undefined;
        v = valueOf(effMetric, merged);
      }
      m.set(s.id, v);
    }
    return m;
  }, [network, now, live, effMetric, slider, day]);

  const styles = useMemo(() => {
    const m = new Map<string, SegmentStyle>();
    for (const s of network ?? []) {
      const v = values.get(s.id) ?? null;
      const label = v === null ? "" : labelOf(effMetric, v);
      m.set(s.id, { color: colorFor(effMetric, v), label, title: `${segmentName(s)}\n${t[`m_${effMetric}`]}: ${label || t.noData}` });
    }
    return m;
  }, [network, values, effMetric, t]);

  // The list says the same thing as the map: the segments that stand out for the chosen measure.
  const ranked = useMemo(() => {
    const rows = (network ?? []).flatMap((s) => {
      const v = values.get(s.id) ?? null;
      return v === null || (effMetric === "delay" && v < 60) ? [] : [{ s, v }];
    });
    const key = (v: number) => (effMetric === "speed" ? v : effMetric === "dev" ? -Math.abs(v) : -v);
    return rows.sort((a, b) => key(a.v) - key(b.v)).slice(0, LIST_ROWS);
  }, [network, values, effMetric]);
  // "Compared with usual" needs three of the same weekday; until then the map would be all grey.
  const hasTypical = useMemo(() => Object.values(now?.segments ?? {}).some((s) => s.dev !== null), [now]);
  const missing = [...values.values()].filter((v) => v === null).length;
  const roadEvents = useMemo(
    () =>
      (now?.events ?? [])
        .filter((e) => e.endedAtUtc === null && (e.type === "accident" || e.type === "closure" || e.type === "roadworks"))
        .sort((a, b) => EVENT_TYPES.indexOf(a.type) - EVENT_TYPES.indexOf(b.type) || b.startedAtUtc.localeCompare(a.startedAtUtc)),
    [now],
  );

  const selectedSeg = network?.find((s) => s.id === selected) ?? null;
  const segEvents = useMemo(() => (selected ? (now?.events ?? []).filter((e) => e.segmentIds.includes(selected)) : []), [now, selected]);
  const eventTitle = useCallback((e: PublicEvent) => `${t.eventType[eventKind(e)]}: ${(lang === "en" ? e.description.en : e.description.hr) ?? ""}`.slice(0, 240), [t, lang]);
  const meteoTitle = useCallback(
    (w: Weather) =>
      [
        stationName(w),
        w.airTemperatureC !== null && `${t.temp}: ${num(w.airTemperatureC, lang, 1)} °C`,
        w.roadSurfaceTemperatureC !== null && `${t.roadTemp}: ${num(w.roadSurfaceTemperatureC, lang, 1)} °C`,
        w.roadCondition && w.roadCondition !== "other" && `${t.surface}: ${t.surfaceIs[w.roadCondition]}`,
        w.precipitation && `${t.precipitation}: ${t.precipitationIs[w.precipitation]}`,
        w.windGustKmh !== null && `${t.gust}: ${num(w.windGustKmh, lang)} km/h`,
        icy(w) && t.icyHint,
        time(w.measuredAtUtc, lang),
      ]
        .filter(Boolean)
        .join("\n"),
    [t, lang],
  );
  const restTitle = useCallback(
    (r: RestAreasFile["areas"][number]) =>
      [r.name ?? r.id, r.facilities.includes("electricChargingStation") && t.layerChargers, facilityList(r, t.facility), r.spaces ? `${t.spaces}: ${r.spaces}` : null, r.updatedAtUtc && t.restSource(date(r.updatedAtUtc.slice(0, 10), lang))].filter(Boolean).join("\n"),
    [t, lang],
  );

  const roads = useMemo(() => buildRoads(network ?? []), [network]);
  const legs = useMemo(() => (network && from && to ? findRoute(network, from, to) : null), [network, from, to]);
  const onRoute = useMemo(() => (legs ? new Set(legs.map((s) => s.id)) : null), [legs]);
  const oldRoad = useOldRoad(legs);
  const oldLines = trip && oldRoad ? oldRoad.lines : NO_LINES;
  const mapCameras = useMemo(() => (onRoute ? cameras.filter((c) => onRoute.has(c.segmentId)) : cameras), [cameras, onRoute]);
  const cameraTitle = useCallback((c: Camera) => `${c.title}\n${cameraDirection(c, t)}`, [t]);
  // The rest of the trip, or of the same motorway, in order.
  const openCamera = (id: string) => {
    if (viewing?.some((c) => c.id === id)) return setViewingId(id);
    if (inState) {
      const c = stateCameras.find((x) => x.id === id);
      if (!c) return;
      setViewingId(id);
      return setViewing(nearest(onFerries ? portCameras : stateCameras, c, Infinity).slice(0, 12));
    }
    const segmentId = cameras.find((c) => c.id === id)?.segmentId;
    const way = legs?.some((s) => s.id === segmentId) ? legs : (roads.find((r) => r.stretches.some((st) => st.down?.id === segmentId || st.up?.id === segmentId))?.stretches.flatMap((st) => [st.down, st.up]) ?? []);
    setViewingId(id);
    setViewing(camerasOn(cameras, way));
  };
  const mapTrucks = useMemo(() => fixed.trucks.filter((p) => (!onRoute || onRoute.has(p.segmentId)) && [...needs].every((n) => p.has.includes(n))), [fixed, onRoute, needs]);
  const truckTitle = useCallback((p: TruckPark) => [p.name, t.truckSpaces(p.spaces), truckFacilities(p, t.truckHas), t.truckSource].filter(Boolean).join("\n"), [t]);
  const tollTitle = useCallback((s: TollStation) => t.tollStation(s.name, s.road), [t]);
  const tollLink = useCallback((s: TollStation) => (s.station ? { href: `/cestarina/?od=${encodeURIComponent(s.station)}${lang === "en" ? "&lang=en" : ""}`, text: t.tollFromHere } : null), [t, lang]);
  const chooseTrip = useCallback(
    (a: Place | null, b: Place | null) => {
      setFrom(a);
      setTo(b);
      setSelected(null);
      if (a && b) {
        setRoad(null);
        setSlider(null);
        sheet.setSnap("peek");
      } else if (!a && !b) sheet.setSnap("peek");
    },
    [sheet.setSnap],
  );
  const [picking, setPicking] = useState<Field | null>(null);
  const [pickSame, setPickSame] = useState(false);
  const startPicking = (f: Field | null) => {
    setPicking(f);
    setPickSame(false);
    if (!f) return;
    setViewing(null);
    setSelected(null);
    setSite(null);
    setFocus(null);
    setRoad(null);
    sheet.setSnap("peek");
  };
  const setEnd = (f: Field, p: Place) => {
    const other = f === "from" ? to : from;
    // The same place at both ends: the newer choice stays.
    const kept = other?.name === p.name ? null : other;
    if (!kept) startPicking(f === "from" ? "to" : "from");
    else setPicking(null);
    if (inState) setRoad(null);
    f === "from" ? chooseTrip(p, kept) : chooseTrip(kept, p);
  };
  const setEndRef = useRef(setEnd);
  setEndRef.current = setEnd;
  const pickingRef = useRef(picking);
  pickingRef.current = picking;
  const pick = {
    on: picking !== null,
    start: useMemo<[number, number] | null>(() => {
      const one = !trip && (from ?? to);
      const s = one && network?.find((x) => x.properties.fromJunction === one.nodes[0]);
      return s ? (s.geometry.coordinates[0] as [number, number]) : null;
    }, [trip, from, to, network]),
    startIsFrom: from !== null,
    at: (at: { lon: number; lat: number }, kmPerPx: number) => {
      const spot = placeAt(places, network ?? [], at, kmPerPx);
      return spot && { place: spot.place, title: spot.place.name, note: spot.km >= PICK_FAR_KM ? t.pickNear(num(spot.km, lang)) : null };
    },
    onTap: (p: Place) => {
      const f = pickingRef.current;
      if (!f) return;
      if ((f === "from" ? to : from)?.name === p.name) return setPickSame(true);
      setPickSame(false);
      setEndRef.current(f, p);
    },
    onSet: (f: Field, p: Place) => setEndRef.current(f, p),
    from: t.pickAsFrom,
    to: t.pickAsTo,
  };
  // A shared link names both ends of the trip.
  useEffect(() => {
    if (tripRead.current || places.length === 0) return;
    tripRead.current = true;
    const q = new URLSearchParams(location.search);
    const a = placeNamed(places, q.get("od"));
    const b = placeNamed(places, q.get("do"));
    if (!a || !b) return;
    setFrom(a);
    setTo(b);
    setRoad(null);
    sheet.setSnap("peek");
  }, [places, sheet.setSnap]);
  const kept = useTrips();
  const keptTrips = useMemo(
    () =>
      kept.flatMap((k) => {
        const a = placeNamed(places, k.od);
        const b = placeNamed(places, k.do);
        const way = a && b && network ? findRoute(network, a, b) : null;
        if (!a || !b || !way) return [];
        const on = new Set(way.map((x) => x.id));
        const now_ = Date.now();
        const here = (now?.events ?? []).filter((e) => e.endedAtUtc === null && Date.parse(e.startedAtUtc) <= now_ && e.segmentIds.some((id) => on.has(id)));
        return [{ a, b, ...routeTime(way, travel, now?.segments ?? {}), accidents: here.filter((e) => e.type === "accident").length, closures: here.filter((e) => eventKind(e) === "closure").length }];
      }),
    [kept, places, network, travel, now],
  );
  const roadShown = roads.find((r) => r.road === road) ?? null;
  const other = selectedSeg ? opposite(roads, selectedSeg) : null;
  const selectedWeather = useMemo(() => (selectedSeg ? weatherFor(weather, selectedSeg, other) : null), [weather, selectedSeg, other]);
  const chargers = useMemo(() => (rest?.areas ?? []).filter((a) => a.facilities.includes("electricChargingStation")), [rest]);
  const spots = useMemo(() => (onRoute ? (signs?.spots ?? NO_SPOTS).filter((s) => onRoute.has(s.segmentId)) : (signs?.spots ?? NO_SPOTS)), [signs, onRoute]);
  const signTitle = useCallback(
    (s: SignSpot) => {
      const seg = network?.find((x) => x.id === s.segmentId);
      return [
        s.limitKmh !== null ? t.limitShown(s.limitKmh) : null,
        ...s.kinds.map((k) => t.signKind[k]),
        s.message,
        seg && t.towards(titleCase(seg.properties.toJunction)),
        s.setAtUtc && t.signSet(time(s.setAtUtc, lang, true)),
      ]
        .filter(Boolean)
        .join("\n");
    },
    [network, t, lang],
  );
  const stateCameras = useMemo(() => (state?.now?.cameras ?? []).map(asCamera), [state]);
  const ports = useMemo(() => Object.values(ferries?.ports ?? {}).filter((p) => !p.approx), [ferries]);
  const portCameras = useMemo(() => stateCameras.filter((c) => ports.some((p) => distanceKm(c, p) <= PORT_AREA_KM)), [stateCameras, ports]);
  const stateEvents = useMemo(() => (state?.now?.reports ?? []).filter((x) => (onFerries ? ports.some((p) => distanceKm(x, p) <= PORT_AREA_KM) : road === "D" || x.road === road) && (x.type === "roadworks" ? stateShow.roadworks : stateShow.closures)), [state, stateShow, road, onFerries, ports]);
  const stateMapEvents = useMemo(() => stateEvents.map(asEvent), [stateEvents]);
  const stateMeteo = useMemo(() => (state?.now?.weather ?? []).map(asWeather), [state]);
  const stateMapShow = useMemo(() => ({ cameras: stateShow.cameras, meteo: stateShow.meteo, labels: stateShow.labels, events: true, trucks: false, tolls: false, signs: false, chargers: false, rest: false }), [stateShow]);
  const stateEventTitle = useCallback((e: PublicEvent) => [`${e.road ? `${e.road}: ` : ""}${t.eventType[eventKind(e)]}`, (lang === "en" ? e.description.en : null) ?? e.description.hr].filter(Boolean).join("\n"), [t, lang]);
  const chooseSite = useCallback(
    (id: string | null) => {
      setSite(id);
      setFocus(null);
      if (id && matchMedia("(max-width: 760px)").matches) setViewing(null);
      if (id) sheet.setSnap(snapFor(road, id));
    },
    [sheet.setSnap, road],
  );
  const portDots = useMemo<StateLayer["sites"]>(() => {
    const line = ferries?.lines.find((l) => lineId(l.no) === site);
    return Object.entries(ferries?.ports ?? {}).flatMap(([id, p]) => (p.approx ? [] : [{ id, lon: p.lon, lat: p.lat, road: !line || line.stops.includes(id) ? FERRIES : null, color: "#0e7490", label: p.name, title: p.name }]));
  }, [ferries, site]);
  const stateLayer = useMemo<StateLayer | null>(
    () =>
      inState
        ? {
            transit: transit.layer,
            roads: onTransit ? NO_ROADS : (state?.network.roads ?? NO_ROADS),
            road: road === "D" || onTransit ? null : road,
            ferries: (onTransit ? [] : (ferries?.lines ?? [])).map((l) => {
              const on = onFerries && !!site && (site === lineId(l.no) || l.stops.includes(site));
              return { no: l.no, line: l.line, on, opacity: !onFerries ? 0.5 : site && !on ? 0.2 : 0.9, title: `${l.no} ${lineName(l, ferries!.ports).name}\n${t.ferryKind[l.kind ?? "unknown"]}` };
            }),
            ports: onFerries,
            onFerry: (no) => {
              if (!onFerries) chooseRoadRef.current(FERRIES);
              chooseSite(lineId(no));
            },
            sites: onTransit ? [] : onFerries ? portDots : (state?.sites ?? []).map((v) => ({
              id: v.id,
              lon: v.site.lon,
              lat: v.site.lat,
              road: v.site.road,
              color: stateColour(stateMetric, v),
              label: stateMetric === "speed" ? (v.speed === null ? "" : num(v.speed, lang)) : v.vph === null ? "" : num(v.vph, lang),
              title: `${[v.site.road, siteName(v, t.stateCounter)].filter(Boolean).join(", ")}\n${t.m_speed}: ${v.speed === null ? t.noData : `${num(v.speed, lang)} km/h`}\n${t.m_vph}: ${v.vph === null ? t.noData : num(v.vph, lang)}`,
            })),
            selectedSite: site?.startsWith("l.") ? null : site,
            works: stateEvents.flatMap((x) => (x.line ? [{ type: x.type, line: x.line }] : [])),
            focus,
            onSite: chooseSite,
            onRoad: (r) => chooseRoadRef.current(r),
          }
        : null,
    [inState, onTransit, transit.layer, onFerries, ferries, portDots, state, road, stateMetric, site, stateEvents, focus, chooseSite, t, lang],
  );
  const siteValue = inState ? (state?.sites.find((v) => v.id === site) ?? null) : null;
  const chooseRoad = (r: string | null) => {
    if (isState(r) !== isState(road) || isFerries(r) !== onFerries || isTransit(r) !== onTransit) setViewing(null);
    setSite(null);
    setFocus(null);
    setRoad(r);
    setSelected(null);
    sheet.setSnap(snapFor(r, null));
  };
  const chooseRoadRef = useRef(chooseRoad);
  chooseRoadRef.current = chooseRoad;
  // The points of the network where the weather matters most now.
  const extremes = useMemo(() => {
    const pick = (value: (w: Weather) => number | null, better: (a: number, b: number) => boolean) =>
      weather.reduce<Weather | null>((best, w) => {
        const v = value(w);
        return v !== null && w.nearestSegmentId && (!best || better(v, value(best)!)) ? w : best;
      }, null);
    const surface = weather.filter((w) => w.roadCondition === "dry" || w.roadCondition === "wet");
    return {
      wet: surface.filter((w) => w.roadCondition === "wet").length,
      surface: surface.length,
      cold: pick((w) => w.roadSurfaceTemperatureC, (a, b) => a < b),
      gust: pick((w) => w.windGustKmh, (a, b) => a > b),
      fog: pick((w) => (w.visibilityM !== null && w.visibilityM < 1000 ? w.visibilityM : null), (a, b) => a < b),
    };
  }, [weather]);

  const today = localParts(new Date()).date;

  const flip = <T extends Record<string, boolean>>(v: T, set: (v: T) => void) => (k: keyof T & string, label: string, count?: number | null) => ({ key: k, label, on: v[k]!, count, toggle: () => set({ ...v, [k]: !v[k] }) });
  const garageLayer = () => flip(cityOn, setCityOn)("garages", t.garages, garages.count);
  const layerGroups = (): LayerGroup[] => {
    if (onTransit) {
      const f = flip(transit.show, transit.setShow);
      return [{ title: t.alsoOnMap, items: [f("bikeParking", t.bikeParking, transit.city?.bikeParking.length), f("bikeLanes", t.bikeLanes)] }];
    }
    if (inState) {
      const f = flip(stateShow, setStateShow);
      const reports = state?.now?.reports ?? [];
      const n = (works: boolean) => (onFerries ? null : reports.filter((x) => (road === "D" || x.road === road) && (x.type === "roadworks") === works).length);
      return [
        { title: t.layersRoad, items: [f("closures", t.stateClosed, n(false)), f("roadworks", t.eventTypes.roadworks!, n(true))] },
        { title: t.layersBeside, items: [f("cameras", t.layerCameras, onFerries ? portCameras.length : stateCameras.length), ...(onFerries ? [] : [f("meteo", t.layerMeteo, state?.now?.weather.length), f("labels", t.layerLabels), garageLayer()])] },
      ];
    }
    const e = flip(typesOn, setTypesOn);
    const f = flip(show, setShow);
    const open = (ty: string) => (now?.events ?? []).filter((x) => x.type === ty && x.endedAtUtc === null).length;
    return [
      { title: t.layersRoad, items: [...EVENT_TYPES.map((ty) => e(ty, t.eventTypes[ty]!, open(ty))), f("signs", t.layerSigns, signs?.spots.length)] },
      {
        title: t.layersBeside,
        items: [f("cameras", t.layerCameras, cameras.length), f("rest", t.layerRest, rest?.areas.length), f("chargers", t.layerChargers, chargers.length), f("tolls", t.layerTolls, fixed.tolls.length), f("trucks", t.layerTrucks, fixed.trucks.length), garageLayer()],
        extra: show.trucks && (
                  <fieldset className="needs">
                    <legend className="small muted">{t.truckNeeds}</legend>
                    {TRUCK_NEEDS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={needs.has(n)}
                        onClick={() => {
                          const next = new Set(needs);
                          if (!next.delete(n)) next.add(n);
                          setNeeds(next);
                        }}
                      >
                        {t.truckHas[n]}
                      </button>
                    ))}
                    <p className="small muted">
                      {mapTrucks.length} / {fixed.trucks.length}. {t.truckSource}
                    </p>
                  </fieldset>
                ),
      },
      { title: t.layersOther, items: [f("meteo", t.layerMeteo, weather.length), f("labels", t.layerLabels)] },
    ];
  };

  if (network === null) return <main className="center-msg">{t.loadFailed}</main>;

  return (
    <main className={`home ${onTransit ? "on-transit" : onFerries ? "on-ferries" : inState ? "on-state" : ""} ${trip ? "on-trip" : ""} ${viewing ? "with-camera" : ""} ${away ? "away" : ""}`}>
      {view && network && (
        <MapView
          segments={network}
          styles={styles}
          selectedId={selected}
          onSelect={select}
          label={onTransit ? t.transitMap : onFerries ? t.ferryMap : inState ? t.stateMap : t.roadMap}
          state={stateLayer}
          events={inState ? stateMapEvents : onRoute ? events.filter((e) => e.segmentIds.some((id) => onRoute.has(id))) : events}
          eventTitle={inState ? stateEventTitle : eventTitle}
          road={inState ? null : road}
          route={onRoute}
          signs={spots}
          signTitle={signTitle}
          chargers={onRoute ? chargers.filter((c) => c.nearestSegmentId && onRoute.has(c.nearestSegmentId)) : chargers}
          meteo={onTransit ? NO_WEATHER : inState ? stateMeteo : weather}
          meteoTitle={meteoTitle}
          restAreas={rest?.areas ?? []}
          restTitle={restTitle}
          cameras={onTransit ? NO_CAMERAS : onFerries ? portCameras : inState ? stateCameras : mapCameras}
          cameraTitle={cameraTitle}
          onCamera={openCamera}
          watching={watching}
          trucks={mapTrucks}
          truckTitle={truckTitle}
          tolls={fixed.tolls}
          tollTitle={tollTitle}
          tollLink={tollLink}
          onLink={(href) => router.push(href, { scroll: false })}
          pick={pick}
          oldRoad={oldLines}
          onLayers={onTransit && transit.op !== "zet" ? null : () => setLayersOpen(true)}
          layersLabel={t.layers}
          garages={garages.shown}
          show={inState ? stateMapShow : show}
          view={view}
          onView={setView}
        />
      )}
      {layersOpen && (
        <Layers
          groups={layerGroups()}
          note={onTransit ? t.cityNote : cityOn.garages && !onFerries ? t.garagesNote : undefined}
          onReset={onTransit ? undefined : () => (setCityOn({ garages: false }), inState ? setStateShow(STATE_SHOW) : (setShow(SHOW), setTypesOn(TYPES_SHOW), setNeeds(new Set())))}
          onClose={() => setLayersOpen(false)}
        />
      )}
      {viewing && <CameraViewer cameras={viewing} id={viewingId} onShow={setViewingId} onClose={() => setViewing(null)} />}
      {network === undefined && <RoadLoader />}

      {!trip && !picking && <RoadPicker roads={roads} road={road} onRoad={chooseRoad} onSite={chooseSite} ferries={{ file: ferries, port: site, onPort: chooseSite }} transit={{ operators: transit.operators, op: transit.op, onOp: chooseSite }} />}
      <RoutePlanner kept={keptTrips} places={places} roads={roads} network={network ?? []} from={from} to={to} onChange={chooseTrip} onStretch={(st) => {
          if (inState) chooseRoad(null);
          select((st.down ?? st.up)!.id);
        }}
        onStateRoad={chooseRoad}
        picking={picking}
        pickSame={pickSame}
        onPicking={startPicking}
      />

      <aside className="side" ref={side} data-snap={sheet.snap} {...sheet.handlers} onClick={sheet.open}>
        <button className="grab" data-grab onClick={sheet.toggle} aria-label={t.sheetSize} />
        <div className="side-scroll" data-scroll>
          {onTransit ? (
            <TransitPanel data={transit} onChoose={chooseSite} onLayers={() => setLayersOpen(true)} />
          ) : onFerries ? (
            <FerryPanel file={ferries} state={state} chosen={site} cameras={stateCameras} onCamera={openCamera} onChoose={chooseSite} />
          ) : inState ? (
            siteValue && state ? (
              <SitePanel key={siteValue.id} value={siteValue} data={state} cameras={stateCameras} onCamera={openCamera} onSite={chooseSite} onRoad={chooseRoad} onClose={() => chooseSite(null)} />
            ) : (
              <StatePanel
                key={road}
                data={state}
                road={road!}
                metric={stateMetric}
                onMetric={setStateMetric}
                onSite={chooseSite}
                onReport={(x) => {
                  setFocus({ lon: x.lon, lat: x.lat, title: stateEventTitle(asEvent(x)) });
                  sheet.setSnap("half");
                }}
                onStation={(w) => {
                  setFocus({ lon: w.lon, lat: w.lat, title: meteoTitle(asWeather(w)) });
                  sheet.setSnap("half");
                }}
              />
            )
          ) : selectedSeg ? (
            <Panel
              key={selectedSeg.id}
              segment={selectedSeg}
              now={now?.segments[selectedSeg.id]}
              live={live?.segments.get(selectedSeg.id)}
              hourUtc={now?.hourUtc ?? null}
              events={segEvents}
              weather={selectedWeather}
              signs={signs?.bySegment.get(selectedSeg.id)}
              restAreas={(rest?.areas ?? []).filter((a) => a.nearestSegmentId && (a.nearestSegmentId === selectedSeg.id || a.nearestSegmentId === other?.id))}
              cameras={camerasOn(cameras, [selectedSeg, other])}
              onCamera={openCamera}
              trucks={fixed.trucks.filter((p) => p.segmentId === selectedSeg.id || p.segmentId === other?.id)}
              opposite={other}
              onSelect={select}
              onClose={() => select(null)}
              onCompare={(id) => {
                location.href = `/statistika/?c=${encodeURIComponent(id)}${lang === "en" ? "&lang=en" : ""}#usporedba`;
              }}
            />
          ) : trip ? (
            <RoutePanel
              from={from}
              to={to}
              legs={legs}
              now={now}
              travel={travel}
              weather={weather}
              signs={signs}
              restAreas={rest?.areas ?? []}
              cameras={cameras}
              onCamera={openCamera}
              trucks={fixed.trucks}
              oldRoad={oldRoad}
              colour={(id) => styles.get(id)?.color ?? NO_DATA}
              label={(id) => styles.get(id)?.label ?? ""}
              onSelect={select}
            />
          ) : (
            <>
              <div className="now">
              <div data-peek>
                {!roadShown && keptTrips.length > 0 && (
                  <ul className="my-trips" aria-label={t.trips}>
                    {keptTrips.map((k) => (
                      <TripCard key={`${k.a.name}|${k.b.name}`} {...k} known={!!now || travel.size > 0} onOpen={() => chooseTrip(k.a, k.b)} />
                    ))}
                  </ul>
                )}
                <div className="peek-head">
                  <div className="when" role="group" aria-label={t.measure}>
                    {METRICS.filter((m) => m !== "dev" || metric === "dev" || hasTypical).map((m) => (
                      <button key={m} aria-pressed={metric === m} onClick={() => setMetric(m)}>
                        {t[`short_${m}`]}
                      </button>
                    ))}
                  </div>
                  {!slider && live && Date.now() - Date.parse(live.atUtc) > LIVE_LATE_MS ? (
                    <span className="small warn-text">{t.staleShort(localParts(new Date(live.atUtc)).date === today ? time(live.atUtc, lang) : dayMonth(live.atUtc, lang))}</span>
                  ) : (
                    <span className="muted small">
                      {slider ? (day ? (sliderHour ? time(sliderHour, lang) : "") : t.noData) : live ? t.liveAt(time(live.atUtc, lang)) : now?.hourUtc ? t.hourShort(time(now.hourUtc, lang)) : <Bone w="4rem" />}
                    </span>
                  )}
                </div>
                <Legend metric={effMetric} />
                {slider && day && (
                  <div className="scrub">
                    <button className="icon-btn" onClick={() => setSlider({ ...slider, playing: !slider.playing })} aria-label={slider.playing ? t.pause : t.play}>
                      <Icon name={slider.playing ? "pause" : "play"} size={20} />
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={lastIndex}
                      value={Math.min(slider.index, lastIndex)}
                      onChange={(e) => setSlider({ ...slider, index: Number(e.target.value), playing: false })}
                      aria-label={t.timeSlider}
                      aria-valuetext={sliderHour ? time(sliderHour, lang) : undefined}
                    />
                    <output>{sliderHour ? time(sliderHour, lang) : ""}</output>
                  </div>
                )}
              </div>
              <div className="controls">
                <div className="when">
                  <button aria-pressed={!slider} onClick={() => setSlider(null)}>
                    {t.sliderNow}
                  </button>
                  {[
                    [today, t.today],
                    [addDays(today, -1), t.yesterday],
                  ].map(([d, label]) => (
                    <button key={d} aria-pressed={slider?.date === d} onClick={() => setSlider({ date: d!, index: slider && slider.date === d ? slider.index : 0, playing: false })}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              </div>

              {roadShown && <RoadStrip road={roadShown} colour={(id) => styles.get(id)?.color ?? NO_DATA} label={(id) => styles.get(id)?.label ?? ""} signs={slider ? null : signs} onSelect={select} />}

              <section>
                <h2>{t[`list_${effMetric}`]}</h2>
                {ranked.length === 0 ? (
                  now ? <p className="muted">{t.metricPending}</p> : <RowBones n={LIST_ROWS} />
                ) : (
                  <ul className="rows">
                    {ranked.map(({ s, v }) => (
                      <li key={s.id}>
                        <button onClick={() => select(s.id)}>
                          <SegmentLabel s={s} />
                          <span className="row-value">
                            <span className="swatch" style={{ background: colorFor(effMetric, v) }} aria-hidden />
                            {labelOf(effMetric, v)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {ranked.length > 0 && missing > 0 && <p className="muted small">{t.missingCount(missing, values.size)}</p>}
              </section>

              {weather.length > 0 && (
                <section>
                  <h2>{t.weatherNow}</h2>
                  <ul className="rows">
                    {extremes.surface > 0 && (
                      <li className="row-plain">
                        <span>{t.wetStations}</span>
                        <span className="row-value">{t.ofStations(extremes.wet, extremes.surface)}</span>
                      </li>
                    )}
                    {(
                      [
                        [t.coldestRoad, extremes.cold, extremes.cold && `${num(extremes.cold.roadSurfaceTemperatureC, lang, 1)} °C`],
                        [t.strongestGust, extremes.gust, extremes.gust && `${num(extremes.gust.windGustKmh, lang)} km/h`],
                        [t.worstVisibility, extremes.fog, extremes.fog && `${num(extremes.fog.visibilityM, lang)} m`],
                      ] as const
                    ).map(
                      ([label, w, value]) =>
                        w && (
                          <li key={label}>
                            <button onClick={() => select(w.nearestSegmentId)}>
                              <span>
                                {label}
                                <span className="muted small row-note">{stationName(w)}</span>
                              </span>
                              <span className="row-value">{value}</span>
                            </button>
                          </li>
                        ),
                    )}
                  </ul>
                </section>
              )}

              <section>
                <h2>{t.onRoad}</h2>
                {!now && <RowBones n={3} />}
                {now && roadEvents.length === 0 && <p className="muted">{t.onRoadNone}</p>}
                <ul className="rows">
                  {(allEvents ? roadEvents : roadEvents.slice(0, LIST_ROWS)).map((e) => (
                    <li key={e.id}>
                      <button onClick={() => e.segmentIds[0] && select(e.segmentIds[0])} disabled={!e.segmentIds[0]}>
                        <span className="event-row">
                          <strong className={`type-${eventKind(e)}`}>
                            {e.road} {t.eventType[eventKind(e)]}
                          </strong>
                          <span className="clamp">{(lang === "en" ? e.description.en : e.description.hr) ?? e.description.hr ?? ""}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {!allEvents && roadEvents.length > LIST_ROWS && (
                  <button className="link" onClick={() => setAllEvents(true)}>
                    {t.showAll(roadEvents.length)}
                  </button>
                )}
              </section>

              <p className="muted small">{t.footer}</p>
            </>
          )}
        </div>
      </aside>
    </main>
  );

  function labelOf(m: Metric, v: number): string {
    switch (m) {
      case "vph":
        return `${num(v, lang)}`;
      case "speed":
        return `${num(v, lang)} km/h`;
      case "dev":
        return pct(v, lang, true);
      case "delay":
        return minutes(v, lang);
    }
  }
}

function SegmentLabel({ s }: { s: Segment }) {
  const p = s.properties;
  return (
    <span className="seg-label">
      <span className="shield">{p.road}</span>
      <span>
        {titleCase(p.fromJunction)} → {titleCase(p.toJunction)}
      </span>
    </span>
  );
}

function Legend({ metric }: { metric: Metric }) {
  const { t } = useLang();
  const s = SCALES[metric];
  const unit = metric === "vph" ? t.unitVph : metric === "speed" ? t.unitKmh : "";
  return (
    <div className="legend" role="img" aria-label={`${t.legend}: ${t[`m_${metric}`]} ${unit}`}>
      {s.colors.map((c, i) => (
        <span key={c} style={{ background: c }}>
          {i > 0 && <small>{s.format(s.stops[i - 1]!)}</small>}
        </span>
      ))}
      <span className="legend-none" style={{ background: NO_DATA }}>
        <small>{t.noData}</small>
      </span>
    </div>
  );
}

/** A kept trip as it is now. */
function TripCard({ a, b, totalS, delayS, accidents, closures, known, onOpen }: { a: Place; b: Place; totalS: number; delayS: number; accidents: number; closures: number; known: boolean; onOpen: () => void }) {
  const { t, lang } = useLang();
  const notes = [delayS >= DELAY_MIN_S && t.routeDelay(minutes(delayS, lang)), accidents > 0 && t.tripAccidents(accidents), closures > 0 && t.tripClosures(closures)].filter(Boolean);
  return (
    <li>
      <button className={closures || accidents ? "bad" : delayS >= DELAY_MIN_S ? "slow" : ""} onClick={onOpen}>
        <span>
          <strong>
            {a.name} <span aria-hidden>→</span> {b.name}
          </strong>
          <span className="small row-note">{known ? (notes.length ? notes.join(", ") : t.tripClear) : t.loading}</span>
        </span>
        <span className="row-value">{known ? duration(totalS, lang) : <Bone w="4rem" />}</span>
      </button>
    </li>
  );
}
