/**
 * Files in the public bucket (served under /data/ by the web Worker). Shared by the pipeline,
 * which writes them, and the web app, which reads them. Short keys keep the files small.
 */
import type { LatLon } from "./datex/xml";

/** Median and 25th–75th percentile of one weekday + local hour; n = days behind it. */
export type Cell = { m: number | null; lo: number | null; hi: number | null; n: number };

/** 7 weekdays (0 = Monday) × 24 local hours. */
export type Grid = Cell[][];

export type SegmentNow = {
  vph: number | null;
  speed: number | null;
  /** Counters, or segment length / HAC travel time where counters give no speed. */
  speedFrom: "counter" | "travelTime" | null;
  heavy: number | null;
  /** Typical vehicles per hour for this weekday and hour. */
  typVph: number | null;
  /** (vph − typical) / typical. */
  dev: number | null;
  travelS: number | null;
  freeFlowS: number | null;
  delayS: number | null;
  /** HAC's own "normally expected" travel time, as a fallback while our free-flow value builds up. */
  hacExpectedS: number | null;
};

export type PublicEvent = {
  id: string;
  type: "accident" | "roadworks" | "closure" | "weather" | "other";
  severity: string | null;
  road: string | null;
  direction: "aligned" | "opposite" | null;
  position: LatLon | null;
  segmentIds: string[];
  startedAtUtc: string;
  endedAtUtc: string | null;
  plannedEndUtc: string | null;
  description: { hr: string | null; en: string | null };
  /** Traffic on the event's segments compared with typical, while it lasted (not proof of cause). */
  impact: { dev: number | null; hours: number } | null;
};

/** now.json: the latest complete hour for every segment, plus current events. */
export type NowFile = {
  version: 1;
  generatedAtUtc: string;
  hourUtc: string | null;
  firstDataUtc: string | null;
  segments: Record<string, SegmentNow>;
  events: PublicEvent[];
};

export type RecentHour = {
  h: string;
  vph: number | null;
  speed: number | null;
  heavy: number | null;
  travelS: number | null;
};

export type DayTotal = { date: string; vehicles: number | null; speed: number | null; heavy: number | null; hours: number };

export type ForecastDay = {
  date: string;
  weekday: number;
  /** Public holidays that day (all countries in the calendar), as "HR: Božić". */
  holidays: string[];
  /** Expected vehicles per hour for local hours 0–23 (median and range). */
  hours: Cell[];
};

/** segments/{id}.json */
export type SegmentFile = {
  version: 1;
  id: string;
  generatedAtUtc: string;
  firstDataUtc: string | null;
  /** Local dates the typical values come from. */
  window: { from: string; to: string; days: number };
  recent: RecentHour[];
  typical: { vph: Grid; speed: Grid; travelS: Grid; delayS: Grid };
  freeFlowS: number | null;
  /** Per weekday, the three local hours with the smallest median delay. */
  bestDeparture: { weekday: number; hours: { hour: number; delayS: number }[] }[];
  daily: DayTotal[];
  records: {
    busiestHour: { h: string; vph: number } | null;
    busiestDay: { date: string; vehicles: number } | null;
    slowestHour: { h: string; speed: number } | null;
  };
  forecast: ForecastDay[];
};

export type RankRow = { id: string; value: number };

/** rankings.json */
export type RankingsFile = {
  version: 1;
  generatedAtUtc: string;
  firstDataUtc: string | null;
  /** Last complete local day. */
  date: string | null;
  busiest: RankRow[];
  slowest: RankRow[];
  heaviest: RankRow[];
  /** Latest hour, biggest deviation from typical (both directions). */
  unusual: RankRow[];
  hourUtc: string | null;
  records: { busiestHour: { id: string; h: string; vph: number } | null; busiestDay: { id: string; date: string; vehicles: number } | null };
};

/** network/day/{date}.json: every segment by local hour, for the time slider. */
export type DayFile = {
  version: 1;
  date: string;
  hoursUtc: string[];
  vph: Record<string, (number | null)[]>;
  speed: Record<string, (number | null)[]>;
  /** Share of long vehicles over the day; since 24 Dec 2026. */
  heavy?: Record<string, number>;
};

/** season.json: share of traffic heading to the coast, per day, on the coastal motorways. */
export type SeasonFile = {
  version: 1;
  generatedAtUtc: string;
  roads: { road: string; toSea: "increasing" | "decreasing"; days: { date: string; toSea: number | null; fromSea: number | null }[] }[];
};

export type MeteoStation = {
  id: string;
  name: string | null;
  position: LatLon;
  hourUtc: string;
  windSpeedKmh: number | null;
  windGustKmh: number | null;
  airTemperatureC: number | null;
  roadSurfaceTemperatureC: number | null;
  visibilityM: number | null;
  nearestSegmentId: string | null;
};

/** meteo.json */
export type MeteoFile = { version: 1; generatedAtUtc: string; stations: MeteoStation[] };

export type RestArea = {
  id: string;
  name: string | null;
  position: LatLon;
  road: string | null;
  spaces: number | null;
  facilities: string[];
  updatedAtUtc: string | null;
  nearestSegmentId: string | null;
};

/** rest-areas.json */
export type RestAreasFile = { version: 1; generatedAtUtc: string; areas: RestArea[] };

/** Signs on one gantry: [segment id, lon, lat, sign ids without "VMS:"]. */
export type SignSite = [string, number | null, number | null, string[]];

/** signs.json: where the variable message signs stand. Their state comes from live/signs.xml. */
export type SignsFile = { version: 1; generatedAtUtc: string; sites: SignSite[] };

/** forecast-accuracy.json: how far yesterday's forecasts were from what happened. */
export type ForecastAccuracyFile = {
  version: 1;
  generatedAtUtc: string;
  days: { date: string; mape: number | null; n: number }[];
};

/** network/segments.geojson */
export type SegmentProps = {
  id: string;
  hacLocationId: string;
  road: string;
  fromJunction: string;
  toJunction: string;
  direction: "increasing" | "decreasing";
  fromM: number;
  toM: number;
  lengthKm: number;
  composite: boolean;
  sensorIds: string[];
  sections: string[][];
  geometrySource: "osm" | "routed" | "straight";
  lengthRatio: number | null;
  anchors: number;
};

export type NetworkFile = {
  type: "FeatureCollection";
  attribution: string;
  generatedAtUtc: string;
  features: { type: "Feature"; id: string; geometry: { type: "LineString"; coordinates: [number, number][] }; properties: SegmentProps }[];
};

/** Toll classes in the order used by the price rows. */
export const TOLL_CLASSES = ["IA", "I", "II", "III", "IV"] as const;
export type TollClass = (typeof TOLL_CLASSES)[number];
export type TollPrices = [number, number, number, number, number];

/** tolls.json: HAC price list. Rows are [entry index, exit index, EUR per class, approximate km or null]. */
export type TollFile = {
  version: 1;
  /** Last successful check of the HAC API. */
  checkedAtUtc: string;
  /** When we first saw this price list. */
  changedAtUtc: string;
  stations: string[];
  rows: [number, number, TollPrices, number | null][];
};

/** tolls-history.json: price changes seen since collection started, newest first. */
export type TollHistoryFile = {
  version: 1;
  sinceUtc: string;
  changes: { atUtc: string; rows: { from: string; to: string; before: TollPrices | null; after: TollPrices | null }[] }[];
};

/** The A11 has been free since the 2020 earthquake, though the price list still has it. The government extends this twice a year. */
export const FREE_ROAD = { road: "A11", stations: ["Mraclin", "Buševec", "Lekenik"] as readonly string[], until: "2027-06-30" };
export const isFreeRoad = (road: string, now: Date = new Date()) => road === FREE_ROAD.road && now.toISOString().slice(0, 10) <= FREE_ROAD.until;

/** revenue.json: list-price value of the traffic on HAC motorways, in EUR without VAT. An estimate, not HAC's accounts. */
export type RevenueDay = {
  date: string;
  eur: number;
  /** Part of eur from long vehicles. */
  heavyEur: number;
  /** Part of eur on stretches without their own counts, taken from the neighbouring ones. */
  filledEur: number;
  /** Tolled km (both directions) included in eur. */
  km: number;
};
export type RevenueSegment = { id: string; eur: number; vehicles: number | null; filled: boolean };
export type RevenueFile = {
  version: 1;
  generatedAtUtc: string;
  /** All tolled km, both directions. */
  tollKm: number;
  /** Last complete local day with values; segments and roads are for that day. */
  date: string | null;
  segments: RevenueSegment[];
  roads: { road: string; eur: number; km: number; tollKm: number }[];
  days: RevenueDay[];
  /** Today up to the last processed hour, worked out like a whole day. */
  today: { date: string; eur: number; throughUtc: string } | null;
  /** The A2 is run and tolled by AZM, so it stays out of the numbers above. */
  a2?: { date: string | null; eur: number; km: number; tollKm: number; today: { eur: number; throughUtc: string } | null };
};

/** revenue/{date}.json: the same split for one day; soFar only while that day is still running. */
export type RevenueDayFile = Pick<RevenueFile, "version" | "date" | "segments" | "roads" | "a2"> & { soFar?: RevenueDay & { throughUtc: string } };

/** cameras.json: working cameras along the motorways. The browser loads the pictures from their owners. */
export type Camera = {
  id: string;
  url: string;
  title: string;
  segmentId: string;
  lon: number;
  lat: number;
  /** Where the camera's carriageway leads; missing when the operator does not say. */
  towards?: string;
  /** What the picture looks towards, with the compass direction; only where someone checked it. */
  looks?: { to: string; bearing: number };
};
export type CamerasFile = { version: 2; checkedAtUtc: string; cameras: Camera[] };

/** old-roads.json: state roads next to the motorways as a small graph (from OpenStreetMap). */
export type OldRoadEdge = {
  /** Indexes into nodes. */
  a: number;
  b: number;
  /** "D1"; empty where a gap was bridged. */
  road: string;
  m: number;
  /** Seconds at the speed limit. */
  s: number;
  line: [number, number][];
  /** Counters on this edge, keys of OldRoadsNowFile.sites. */
  sites: string[];
};
export type OldRoadsFile = { version: 1; nodes: [number, number][]; edges: OldRoadEdge[] };

/** old-roads-now.json: [vehicles per hour in both directions, mean speed] at the counters. */
export type OldRoadsNowFile = {
  version: 1;
  generatedAtUtc: string;
  measuredAtUtc: string | null;
  sites: Record<string, [number, number | null]>;
  events: { edge: number; type: PublicEvent["type"]; hr: string | null }[];
};

/** state-network.json: all state roads and the counters beside them (from OpenStreetMap and the counter feed). */
export type StateSite = {
  lon: number;
  lat: number;
  /** "D8"; null where the counter stands on another road. */
  road: string | null;
  /** Nearest settlement. */
  near: string;
  /** Which of several counters by that settlement on the same road, counted along it. */
  no?: number;
  /** Feed ids of the lanes, both directions together. */
  lanes: string[];
};
export type StateNetworkFile = { version: 1; roads: Record<string, [number, number][][]>; sites: Record<string, StateSite> };

export type StateReport = {
  id: string;
  type: PublicEvent["type"];
  road: string | null;
  lon: number;
  lat: number;
  line?: [number, number][];
  title: { hr: string | null; en: string | null };
  /** The whole notice, Croatian only. */
  text: string | null;
  since: string | null;
};
export type StateWeather = {
  id: string;
  lon: number;
  lat: number;
  road: string | null;
  near: string;
  measuredAtUtc: string;
  windSpeedKmh: number | null;
  windGustKmh: number | null;
  airTemperatureC: number | null;
  roadSurfaceTemperatureC: number | null;
};
/** Vehicles per hour in both directions, mean speed, and speed when the road is clear. */
export type StateNow = [vph: number | null, speed: number | null, free: number | null];

/** state-now.json: traffic, notices, cameras and weather away from the motorways. */
export type StateNowFile = {
  version: 1;
  generatedAtUtc: string;
  measuredAtUtc: string | null;
  sites: Record<string, StateNow>;
  reports: StateReport[];
  cameras: { id: string; url: string; title: string; lon: number; lat: number }[];
  weather: StateWeather[];
};

/** state-hours.json: the last 48 hours at every counter. */
export type StateHoursFile = { version: 1; hoursUtc: string[]; sites: Record<string, { vph: (number | null)[]; speed: (number | null)[] }> };
/** state/day/{date}.json: every counter hour by hour on one local day. */
export type StateDayFile = StateHoursFile & { date: string };
/** state/days.json: whole days, one value per date. Speed is weighted by flow. */
export type StateDaysFile = { version: 1; dates: string[]; free: Record<string, number>; sites: Record<string, { vehicles: (number | null)[]; speed: (number | null)[] }> };

/** `ferries.json`: lines and ports. No sailing times: those change by season. */
export type FerryLine = {
  no: string;
  operator: string;
  /** What sails: a ferry that takes vehicles, a fast boat or a ship for passengers; null when not confirmed. */
  kind: "car" | "fast" | "ship" | null;
  stops: string[];
  /** Length of the way at sea. */
  km: number | null;
  line: [number, number][][];
};
export type FerryPort = { name: string; lon: number; lat: number; /** Only the village is known, not the pier: not drawn. */ approx?: boolean };
export type FerryFile = { version: 1; ports: Record<string, FerryPort>; lines: FerryLine[] };

/** Public transport, built once a day from the GTFS files of the national access point. */
export type TransitMode = "tram" | "bus" | "train";
export type TransitOperator = {
  id: string;
  name: string;
  /** City it serves; null for the railway. */
  city: string | null;
  lon: number;
  lat: number;
  stops: number;
  lines: number;
  /** Last day with departures; before today means that only the lines are known. */
  validTo: string | null;
};
export type TransitIndex = { version: 1; generatedAtUtc: string; operators: TransitOperator[] };
export type TransitLine = { id: number; no: string; name: string; mode: TransitMode; line: [number, number][][] };
/** One place with all its platforms. `f`: the file with its departures. */
export type TransitStop = { id: string; name: string; lon: number; lat: number; lines: number[]; f: number };
export type TransitNetwork = { version: 1; operator: string; lines: TransitLine[]; stops: TransitStop[]; /** Which services run on each of the next days. */ days: Record<string, number[]> };
/** Departures of a group of stops: line, direction, service and minutes after midnight (over 1440 after the next midnight). */
export type TransitTimes = { version: 1; stops: Record<string, { l: number; h: string; s: number; t: number[] }[]> };

export type CityPlaces = { version: 1; garages: { name: string; lon: number; lat: number }[]; bikeParking: [number, number][]; bikeLanes: [number, number][][] };

/** Sailings by day and line; every stop with minutes after midnight. */
export type FerryTimes = { version: 1; generatedAtUtc: string; validTo: string | null; days: Record<string, Record<string, [port: string, minute: number][][]>> };
