import type { SegmentNow } from "@puls/shared";

export type Metric = "vph" | "speed" | "dev" | "delay";
export const METRICS: Metric[] = ["vph", "speed", "dev", "delay"];

type Scale = { stops: number[]; colors: string[]; format: (v: number) => string };

/**
 * Colour steps per metric. Sequential scales go light → dark; speed runs dark red (slow) → teal (fast);
 * the deviation scale is diverging around "usual". Colours are chosen to stay apart for common colour-vision deficiencies.
 */
export const SCALES: Record<Metric, Scale> = {
  vph: {
    stops: [250, 500, 1000, 1500, 2000, 3000],
    colors: ["#d7e8f0", "#a9cfe0", "#6fb0cf", "#3d88b8", "#2a5f9e", "#253b7a", "#1d1a4f"],
    format: (v) => `${v}`,
  },
  speed: {
    stops: [40, 60, 80, 100, 120],
    colors: ["#7f0000", "#c0392b", "#e67e22", "#f1c40f", "#5fb49c", "#1b7f79"],
    format: (v) => `${v}`,
  },
  dev: {
    stops: [-0.5, -0.25, -0.1, 0.1, 0.25, 0.5],
    colors: ["#2166ac", "#67a9cf", "#bcd7e8", "#e6e6e6", "#f4b6a0", "#d6604d", "#8e0e1f"],
    format: (v) => `${v > 0 ? "+" : ""}${Math.round(v * 100)} %`,
  },
  delay: {
    stops: [60, 180, 300, 600, 1200],
    colors: ["#e6e6e6", "#f6d08b", "#f0a04b", "#d8613c", "#a52a2a", "#5c0a1e"],
    format: (v) => `${Math.round(v / 60)} min`,
  },
};

export const NO_DATA = "#9aa3ab";

export function colorFor(metric: Metric, v: number | null): string {
  if (v === null || Number.isNaN(v)) return NO_DATA;
  const s = SCALES[metric];
  let i = 0;
  while (i < s.stops.length && v >= s.stops[i]!) i++;
  return s.colors[i]!;
}

export function valueOf(metric: Metric, s: SegmentNow | undefined): number | null {
  if (!s) return null;
  switch (metric) {
    case "vph":
      return s.vph;
    case "speed":
      return s.speed;
    case "dev":
      return s.dev;
    case "delay":
      return s.delayS ?? (s.travelS !== null && s.hacExpectedS !== null ? Math.max(0, s.travelS - s.hacExpectedS) : null);
  }
}
