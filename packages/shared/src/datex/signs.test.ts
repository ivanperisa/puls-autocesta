import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseSigns, parseSignTable } from "./signs";
import { parseWeatherData } from "./weather";

const fixture = (name: string) => readFileSync(new URL(`../../../../fixtures/hac/${name}`, import.meta.url), "utf8");

it("keeps only working signs that tell the driver something", () => {
  const { publishedAtUtc, signs } = parseSigns(fixture("vmsData.xml"));
  expect(publishedAtUtc).toBe("2026-12-22T07:05:54.372Z");
  // Off, "112", an open lane and a lane signal closed for a month are left out.
  expect(signs.map(({ id, limitKmh, kinds, message }) => ({ id, limitKmh, kinds, message }))).toEqual([
    { id: "VMS:A1:BRI:100047", limitKmh: 80, kinds: [], message: null },
    { id: "VMS:A1:BOS:150010", limitKmh: null, kinds: ["slippery"], message: null },
    { id: "VMS:A1:PER:60064", limitKmh: null, kinds: ["fog"], message: null },
    { id: "VMS:A1:DUG:80207", limitKmh: null, kinds: [], message: "OPREZ! RADOVI U ČVORU DUGOPOLJE" },
  ]);
});

it("counts a lane as closed only when the signal is recent", () => {
  const xml = fixture("vmsData.xml").replace("2026-11-18T11:17:51.855+01:00", "2026-12-22T06:00:00.000+01:00");
  expect(parseSigns(xml).signs.find((s) => s.id === "VMS:A1:BOS:150058")?.kinds).toEqual(["laneClosed"]);
});

it("reads where signs stand by their full identifier", () => {
  const places = parseSignTable(fixture("vmsTablePublicationData.xml"));
  expect(places).toHaveLength(8);
  expect(places.find((p) => p.id === "VMS:A1:BRI:100047")).toMatchObject({ road: "A1", direction: expect.any(String), distanceAlongM: expect.any(Number) });
});

it("reads the road surface and precipitation", () => {
  const block = (type: string, body: string) => `<measuredValue index="1"><measuredValue><basicData xsi:type="${type}">${body}</basicData></measuredValue></measuredValue>`;
  const station = (body: string) =>
    `<d2LogicalModel><payloadPublication xmlns:xsi="x" xsi:type="MeasuredDataPublication"><publicationTime>2026-12-22T08:00:00+01:00</publicationTime><siteMeasurements><measurementSiteReference id="W1"/><measurementTimeDefault>2026-12-22T08:00:00+01:00</measurementTimeDefault>${body}</siteMeasurements></payloadPublication></d2LogicalModel>`;
  const wet = block("RoadSurfaceConditionInformation", "<weatherRelatedRoadConditionType>wet</weatherRelatedRoadConditionType><roadSurfaceConditionMeasurements><depthOfSnow><floatingPointMetreDistance>0.05</floatingPointMetreDistance></depthOfSnow></roadSurfaceConditionMeasurements>");
  const rain = block("PrecipitationInformation", "<noPrecipitation>false</noPrecipitation><precipitationDetail><precipitationType>rain</precipitationType><precipitationIntensity><millimetresPerHourIntensity>4.3</millimetresPerHourIntensity></precipitationIntensity></precipitationDetail>");
  expect(parseWeatherData(station(wet + rain)).readings[0]).toMatchObject({ roadCondition: "wet", snowDepthM: 0.05, precipitation: "rain", precipitationMmH: 4.3 });
  expect(parseWeatherData(station(block("PrecipitationInformation", "<noPrecipitation>true</noPrecipitation><precipitationDetail/>"))).readings[0]).toMatchObject({ precipitation: "none", roadCondition: null });
});

it("converts HAC wind from m/s to km/h and drops the 65535 error code", () => {
  const wind = (speed: number, gust: number) =>
    parseWeatherData(`<d2LogicalModel><payloadPublication xmlns:xsi="x" xsi:type="MeasuredDataPublication"><publicationTime>2026-12-22T08:00:00+01:00</publicationTime><siteMeasurements><measurementSiteReference id="W1"/><measurementTimeDefault>2026-12-22T08:00:00+01:00</measurementTimeDefault><measuredValue index="1"><measuredValue><basicData xsi:type="WindInformation"><wind><windSpeed><speed>${speed}</speed></windSpeed><maximumWindSpeed><speed>${gust}</speed></maximumWindSpeed></wind></basicData></measuredValue></measuredValue></siteMeasurements></payloadPublication></d2LogicalModel>`).readings[0];
  expect(wind(10, 20)).toMatchObject({ windSpeedKmh: 36, windGustKmh: 72 });
  expect(wind(10, 65535)).toMatchObject({ windSpeedKmh: 36, windGustKmh: null });
});
