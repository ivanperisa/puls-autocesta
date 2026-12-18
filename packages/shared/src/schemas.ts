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
 * One normalized reading from one detector (one lane of one measuring section).
 * Exactly one of vehicleFlowPerHour / vehicleCount is expected, depending on
 * what the source sends; this is confirmed in phase 0.
 */
export const MeasurementSchema = z.object({
  sensorId: z.string().min(1),
  /** Measuring section (cross-section) the sensor belongs to; lanes of one section are summed. */
  sectionId: z.string().min(1),
  measuredAtUtc: isoUtc,
  periodSeconds: z.number().positive().nullable(),
  vehicleFlowPerHour: z.number().nonnegative().nullable(),
  vehicleCount: z.number().nonnegative().nullable(),
  averageSpeedKmh: z.number().nonnegative().nullable(),
  heavyVehicleShare: z.number().min(0).max(1).nullable(),
});
export type Measurement = z.infer<typeof MeasurementSchema>;

export const HourlyTrafficSchema = z.object({
  segmentId: z.string().min(1),
  hourUtc: isoUtc,
  vehiclesPerHour: z.number().nonnegative().nullable(),
  averageSpeedKmh: z.number().nonnegative().nullable(),
  heavyVehicleShare: z.number().min(0).max(1).nullable(),
  sampleCount: z.number().int().nonnegative(), // at most 12 with a 5-minute fetch
});
export type HourlyTraffic = z.infer<typeof HourlyTrafficSchema>;

export const RoadEventSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["accident", "roadworks", "closure", "weather", "other"]),
  segmentIds: z.array(z.string()),
  startedAtUtc: isoUtc,
  endedAtUtc: isoUtc.nullable(),
  description: z.string(),
});
export type RoadEvent = z.infer<typeof RoadEventSchema>;

export const SOURCE_IDS = ["traffic", "situations", "travelTimes", "meteo", "parking"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const StatusSchema = z.object({
  generatedAtUtc: isoUtc,
  sources: z.record(
    z.enum(SOURCE_IDS),
    z.object({
      lastSuccessUtc: isoUtc.nullable(),
      lastError: z.string().nullable(),
    }),
  ),
});
export type Status = z.infer<typeof StatusSchema>;
