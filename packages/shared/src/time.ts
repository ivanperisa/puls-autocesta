/**
 * Everything is stored in UTC and grouped/displayed in Europe/Zagreb.
 * Local days can have 23 or 25 hours (DST switch), so never assume 24.
 */
export const TIME_ZONE = "Europe/Zagreb";

const HOUR_MS = 3_600_000;

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export type LocalParts = {
  /** YYYY-MM-DD in Europe/Zagreb */
  date: string;
  /** 0–23, local hour */
  hour: number;
  /** 0 = Monday … 6 = Sunday */
  weekday: number;
};

export function localParts(instant: Date | string): LocalParts {
  const d = typeof instant === "string" ? new Date(instant) : instant;
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${String(instant)}`);
  const p: Record<string, string> = {};
  for (const { type, value } of partsFormatter.formatToParts(d)) p[type] = value;
  const weekday = WEEKDAYS.indexOf(p.weekday as (typeof WEEKDAYS)[number]);
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    weekday,
  };
}

/** Truncate to the start of the UTC hour, as an ISO string ("2026-12-18T15:00:00.000Z"). */
export function utcHourStart(instant: Date | string): string {
  const t = (typeof instant === "string" ? new Date(instant) : instant).getTime();
  return new Date(Math.floor(t / HOUR_MS) * HOUR_MS).toISOString();
}

/**
 * All UTC hour starts that fall within one local Zagreb date, in order.
 * Length is 23 on the spring-forward day, 25 on the fall-back day, 24 otherwise.
 */
export function utcHoursOfLocalDate(localDate: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) throw new Error(`Invalid local date: ${localDate}`);
  // Zagreb is UTC+1 or UTC+2, so the local day lies within [D-1 22:00Z, D 23:00Z].
  const base = Date.parse(`${localDate}T00:00:00Z`) - 3 * HOUR_MS;
  const hours: string[] = [];
  for (let i = 0; i < 30; i++) {
    const iso = new Date(base + i * HOUR_MS).toISOString();
    if (localParts(iso).date === localDate) hours.push(iso);
  }
  return hours;
}

/** Storage key parts for a UTC instant: "2026-12-18" and "1505". */
export function utcKeyParts(instant: Date): { date: string; time: string } {
  const iso = instant.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 13) + iso.slice(14, 16) };
}
