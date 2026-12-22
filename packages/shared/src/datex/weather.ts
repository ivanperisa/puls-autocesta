import { at, list, num, payload, text, utc, type Node } from "./xml";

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

const findSnowDepth = (d: Node) =>
  at(d, "roadSurfaceConditionMeasurements", "depthOfSnow", "floatingPointMetreDistance") ??
  at(d, "roadSurfaceConditionMeasurements", "depthOfSnow") ??
  at(d, "precipitationDetail", "depositionDepth", "floatingPointMetreDistance");

const ERROR_CODES = new Set([255, 32767, 65535]);

const valid = (v: number | null, min: number, max: number) =>
  v === null || ERROR_CODES.has(v) || v < min || v > max ? null : v;

export function parseWeatherData(xml: string): { publishedAtUtc: string | null; readings: WeatherReading[] } {
  const pub = payload(xml, "MeasuredDataPublication");
  const readings: WeatherReading[] = [];
  const seen = new Set<string>();
  for (const sm of list<Node>(pub.siteMeasurements)) {
    const stationId = text(at(sm, "measurementSiteReference", "@id"));
    const measuredAtUtc = utc(sm.measurementTimeDefault);
    if (!stationId || !measuredAtUtc || seen.has(`${stationId}|${measuredAtUtc}`)) continue;
    seen.add(`${stationId}|${measuredAtUtc}`);
    const r: WeatherReading = {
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
    };
    for (const mv of list<Node>(sm.measuredValue)) {
      const d = at(list(mv.measuredValue)[0], "basicData") as Node | undefined;
      if (!d) continue;
      // Each basicData block holds one kind of measurement; only fill fields not yet set.
      r.windSpeedKmh ??= valid(num(at(d, "wind", "windSpeed", "speed")), 0, 250);
      r.windGustKmh ??= valid(num(at(d, "wind", "maximumWindSpeed", "speed")), 0, 300);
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
    readings.push(r);
  }
  return { publishedAtUtc: utc(pub.publicationTime), readings };
}
