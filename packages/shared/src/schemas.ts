import { z } from "zod";

const isoUtc = z.string().datetime({ offset: false });

export const SegmentSchema = z.object({
  id: z.string().min(1), // e.g. "A1-karlovac-bosiljevo-jug"
  road: z.string().min(1),
  fromJunction: z.string().min(1),
  toJunction: z.string().min(1),
  direction: z.enum(["increasing", "decreasing"]),
  lengthKm: z.number().positive(),
  sensorIds: z.array(z.string()),
});
export type Segment = z.infer<typeof SegmentSchema>;

/**
 * One normalized counter reading (one lane), as stored in measurements/*.jsonl.gz.
 * HAC sends flow and long-vehicle share as rolling one-hour values and speed over the last minute.
 */
export const MeasurementSchema = z.object({
  sensorId: z.string().min(1),
  /** Measuring cross-section the lane belongs to; lanes of one section are summed. */
  sectionId: z.string().min(1),
  measuredAtUtc: isoUtc,
  vehicleFlowPerHour: z.number().nonnegative().nullable(),
  /** 3600 = rolling one-hour flow. */
  flowPeriodSeconds: z.number().positive().nullable(),
  averageSpeedKmh: z.number().nonnegative().nullable(),
  heavyVehicleShare: z.number().min(0).max(1).nullable(),
});
export type Measurement = z.infer<typeof MeasurementSchema>;

/** One hour of one measuring cross-section (all lanes of one direction at one point). */
export const SectionHourSchema = z.object({
  sectionId: z.string().min(1),
  hourUtc: isoUtc,
  vehiclesPerHour: z.number().nonnegative().nullable(),
  averageSpeedKmh: z.number().nonnegative().nullable(),
  heavyVehicleShare: z.number().min(0).max(1).nullable(),
  /** Smallest number of readings among the lanes. */
  sampleCount: z.number().int().nonnegative(),
  /** Lanes that sent readings this hour. */
  lanes: z.number().int().positive(),
  /** Lanes the site table lists for this cross-section; flow is null when lanes < lanesExpected. */
  lanesExpected: z.number().int().positive(),
});
export type SectionHour = z.infer<typeof SectionHourSchema>;

export const HourlyTrafficSchema = z.object({
  segmentId: z.string().min(1),
  hourUtc: isoUtc,
  vehiclesPerHour: z.number().nonnegative().nullable(),
  averageSpeedKmh: z.number().nonnegative().nullable(),
  heavyVehicleShare: z.number().min(0).max(1).nullable(),
  sampleCount: z.number().int().nonnegative(), // at most 12 with a 5-minute fetch
});
export type HourlyTraffic = z.infer<typeof HourlyTrafficSchema>;

const latLon = z.object({ lat: z.number(), lon: z.number() });

/** An event tracked across snapshots of the situation feed (events/{month}.json.gz, by start month). */
export const RoadEventSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["accident", "roadworks", "closure", "weather", "other"]),
  recordType: z.string(),
  severity: z.string().nullable(),
  segmentIds: z.array(z.string()), // filled in phase 3
  road: z.string().nullable(),
  direction: z.enum(["aligned", "opposite"]).nullable(),
  position: latLon.nullable(),
  operationalLanes: z.number().nullable(),
  startedAtUtc: isoUtc,
  /** null while ongoing. */
  endedAtUtc: isoUtc.nullable(),
  /** "feed": end time given by HAC; "disappeared": record left the feed without one. */
  endReason: z.enum(["feed", "disappeared"]).nullable(),
  /** Planned end announced while the event is still ongoing. */
  plannedEndUtc: isoUtc.nullable(),
  description: z.object({ hr: z.string().nullable(), en: z.string().nullable() }),
  version: z.string().nullable(),
  updatedAtUtc: isoUtc.nullable(),
  firstSeenUtc: isoUtc,
  lastSeenUtc: isoUtc,
});
export type RoadEvent = z.infer<typeof RoadEventSchema>;

export const SOURCE_IDS = ["traffic", "situations", "travelTimes", "meteo", "locations", "parking", "sites", "signTable", "a2Traffic", "a2Meteo", "a2Events", "a2Roadworks", "a2SignTable", "hakEvents", "hakRoadworks", "cameras", "hakCameras", "stateRoads", "hcEvents", "hcRoadworks", "stateMeteo"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const StatusSchema = z.object({
  generatedAtUtc: isoUtc,
  sources: z.record(
    z.enum(SOURCE_IDS),
    z.object({
      /** Time of the newest snapshot found in storage. */
      lastSnapshotUtc: isoUtc.nullable(),
      lastError: z.string().nullable(),
    }),
  ),
  hoursProcessed: z.array(isoUtc),
  rawBytes: z.number().int().nonnegative().nullable(),
  collectionDisabled: z.boolean(),
});
export type Status = z.infer<typeof StatusSchema>;
