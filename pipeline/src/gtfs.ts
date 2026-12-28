import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

/** Splits one CSV line; quotes are rare, so the plain way comes first. */
export function splitCsv(line: string): string[] {
  if (!line.includes('"')) return line.split(",");
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') (cur += '"'), i++;
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") out.push(cur), (cur = "");
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** Reads one table of a GTFS archive row by row: ZET's stop_times is 170 MB unpacked. A missing table is empty. */
export async function eachRow(zip: string, table: string, columns: readonly string[], row: (values: string[]) => void): Promise<void> {
  const child = spawn("unzip", ["-p", zip, `${table}.txt`], { stdio: ["ignore", "pipe", "ignore"] });
  let at: number[] | null = null;
  for await (const raw of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
    const line = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    if (!line) continue;
    const v = splitCsv(line);
    if (!at) at = columns.map((c) => v.indexOf(c));
    else row(at.map((i) => (i < 0 ? "" : (v[i] ?? ""))));
  }
}

export const minutes = (time: string): number | null => {
  const m = /^(\d{1,2}):(\d\d)/.exec(time.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export type Service = { days: boolean[]; from: string; to: string };
const compact = (date: string) => date.replaceAll("-", "");

/** Services that run on a date ("2026-12-28"), by weekday and by exceptions. */
export function servicesOn(date: string, calendar: ReadonlyMap<string, Service>, exceptions: ReadonlyMap<string, ReadonlyMap<string, boolean>>): Set<string> {
  const d = compact(date);
  const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
  const out = new Set<string>();
  for (const [id, s] of calendar) if (s.days[weekday] && s.from <= d && d <= s.to) out.add(id);
  for (const [id, runs] of exceptions.get(d) ?? []) runs ? out.add(id) : out.delete(id);
  return out;
}

export async function readCalendar(zip: string) {
  const calendar = new Map<string, Service>();
  const exceptions = new Map<string, Map<string, boolean>>();
  await eachRow(zip, "calendar", ["service_id", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "start_date", "end_date"], (v) => calendar.set(v[0]!, { days: v.slice(1, 8).map((x) => x === "1"), from: v[8]!, to: v[9]! }));
  await eachRow(zip, "calendar_dates", ["service_id", "date", "exception_type"], (v) => (exceptions.get(v[1]!) ?? exceptions.set(v[1]!, new Map()).get(v[1]!)!).set(v[0]!, v[2] === "1"));
  return { calendar, exceptions };
}
