import { at, latLon, list, num, payload, text, utc, type LatLon, type Node } from "./xml";

/** One reading of one station from b2b.hac.weatherStationsData. */
export type WeatherReading = {
  stationId: string;
  measuredAtUtc: string;
  windSpeedKmh: number | null;
  windGustKmh: number | null;
  windDirectionDeg: number | null;
  airTemperatureC: number | null;
  roadSurfaceTemperatureC: number | null;
  relativeHumidityPct: number | null;
  visibilityM: number | null;
  roadCondition: "dry" | "wet" | "other" | null;
  precipitation: Precipitation | null;
  precipitationMmH: number | null;
  snowDepthM: number | null;
};

export type Precipitation = "none" | "rain" | "sleet" | "snow" | "other";

function precipitationOf(d: Node): Precipitation | null {
  const dry = text(d.noPrecipitation);
  if (dry === "true") return "none";
  const type = text(at(d, "precipitationDetail", "precipitationType"));
  if (type === null) return dry === "false" ? "other" : null;
  if (type === "rain" || type === "drizzle") return "rain";
  if (type === "sleet") return "sleet";
  return /snow/i.test(type) ? "snow" : "other";
}

/**
 * DATEX II says km/h, but HAC's numbers are metres per second: on 22 Dec 2026 the median gust of 113
 * stations was 2.6, against 1.7 m/s in the GFS model. See docs/faza-0-nalazi.md.
 */
const kmh = (ms: number | null) => {
  const v = valid(ms, 0, 80);
  return v === null ? null : Math.round(v * 36) / 10;
};

const findSnowDepth = (d: Node) =>
  at(d, "roadSurfaceConditionMeasurements", "depthOfSnow", "floatingPointMetreDistance") ??
  at(d, "roadSurfaceConditionMeasurements", "depthOfSnow") ??
  at(d, "precipitationDetail", "depositionDepth", "floatingPointMetreDistance");

const ERROR_CODES = new Set([255, 32767, 65535]);

const valid = (v: number | null, min: number, max: number) =>
  v === null || ERROR_CODES.has(v) || v < min || v > max ? null : v;

const emptyReading = (stationId: string, measuredAtUtc: string): WeatherReading => ({
  stationId,
  measuredAtUtc,
  windSpeedKmh: null,
  windGustKmh: null,
  windDirectionDeg: null,
  airTemperatureC: null,
  roadSurfaceTemperatureC: null,
  relativeHumidityPct: null,
  visibilityM: null,
  roadCondition: null,
  precipitation: null,
  precipitationMmH: null,
  snowDepthM: null,
});

/** Each basicData block holds one kind of measurement; only fill fields not yet set. */
function fill(r: WeatherReading, d: Node, wind: (v: number | null) => number | null): void {
  r.windSpeedKmh ??= wind(num(at(d, "wind", "windSpeed", "speed")));
  r.windGustKmh ??= wind(num(at(d, "wind", "maximumWindSpeed", "speed")));
  r.windDirectionDeg ??= valid(num(at(d, "wind", "windDirectionBearing", "directionBearing")), 0, 360);
  r.airTemperatureC ??= valid(num(at(d, "temperature", "airTemperature", "temperature")), -50, 60);
  r.roadSurfaceTemperatureC ??= valid(num(at(d, "roadSurfaceConditionMeasurements", "roadSurfaceTemperature", "temperature")), -50, 80);
  r.relativeHumidityPct ??= valid(num(at(d, "humidity", "relativeHumidity", "percentage")), 0, 100);
  r.visibilityM ??= valid(num(at(d, "visibility", "minimumVisibilityDistance", "integerMetreDistance")), 0, 100_000);
  const surface = text(list(d.weatherRelatedRoadConditionType)[0]);
  if (surface !== null) r.roadCondition ??= surface === "dry" || surface === "wet" ? surface : "other";
  r.precipitation ??= precipitationOf(d);
  r.precipitationMmH ??= valid(num(at(d, "precipitationDetail", "precipitationIntensity", "millimetresPerHourIntensity")), 0, 250);
  r.snowDepthM ??= valid(num(findSnowDepth(d)), 0, 5);
}

/** Stations published as one block per station and kind, wind already in km/h: the A2 and state roads (b2b.weather.datex). */
export function parseWeatherBlocks(xml: string, prefix = ""): (WeatherReading & { position: LatLon | null })[] {
  const out = new Map<string, WeatherReading & { position: LatLon | null }>();
  for (const e of list<Node>(payload(xml, "ElaboratedDataPublication").elaboratedData)) {
    const id = text(at(e, "source", "sourceIdentification"));
    const d = e.basicData as Node | undefined;
    const time = utc(d?.measurementOrCalculationTime);
    if (!id || !d || !time) continue;
    const key = `${id}|${time}`;
    const r = out.get(key) ?? out.set(key, { ...emptyReading(prefix + id, time), position: null }).get(key)!;
    r.position ??= latLon(at(d, "pertinentLocation", "locationForDisplay"));
    fill(r, d, (v) => valid(v, 0, 250));
  }
  return [...out.values()];
}

/** Stations on the A2 (b2b.azm.weather.datex). */
export const parseA2Weather = (xml: string): WeatherReading[] => parseWeatherBlocks(xml, "AZM:").map(({ position: _, ...r }) => r);

export function parseWeatherData(xml: string): { publishedAtUtc: string | null; readings: WeatherReading[] } {
  const pub = payload(xml, "MeasuredDataPublication");
  const readings: WeatherReading[] = [];
  const seen = new Set<string>();
  for (const sm of list<Node>(pub.siteMeasurements)) {
    const stationId = text(at(sm, "measurementSiteReference", "@id"));
    const measuredAtUtc = utc(sm.measurementTimeDefault);
    if (!stationId || !measuredAtUtc || seen.has(`${stationId}|${measuredAtUtc}`)) continue;
    seen.add(`${stationId}|${measuredAtUtc}`);
    const r = emptyReading(stationId, measuredAtUtc);
    for (const mv of list<Node>(sm.measuredValue)) {
      const d = at(list(mv.measuredValue)[0], "basicData") as Node | undefined;
      if (!d) continue;
      fill(r, d, kmh);
    }
    readings.push(r);
  }
  return { publishedAtUtc: utc(pub.publicationTime), readings };
}
