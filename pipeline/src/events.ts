import type { RoadEvent, SituationRecord } from "@puls/shared";

export type Snapshot = { atUtc: string; records: SituationRecord[] };

const max = (a: string | null, b: string | null) => (a === null ? b : b === null ? a : a > b ? a : b);
const min = (a: string, b: string) => (a < b ? a : b);

/**
 * Merge situation snapshots (oldest first) into tracked events.
 * Deterministic and order-independent for the same set of snapshots, so re-running a window
 * gives the same result.
 *
 * An event ends when:
 * - the feed gives an end time that has passed at the snapshot time (endReason "feed"), or
 * - it is missing from the newest snapshot of the window although it was seen earlier
 *   (endReason "disappeared"; end = last time it was seen).
 */
export function mergeEvents(existing: readonly RoadEvent[], snapshots: readonly Snapshot[]): RoadEvent[] {
  const byId = new Map(existing.map((e) => [e.id, { ...e }]));
  const sorted = [...snapshots].sort((a, b) => a.atUtc.localeCompare(b.atUtc));

  for (const snap of sorted) {
    for (const r of snap.records) {
      const prev = byId.get(r.id);
      const start = r.startedAtUtc ?? prev?.startedAtUtc ?? snap.atUtc;
      const feedEnded = r.endedAtUtc !== null && r.endedAtUtc <= snap.atUtc;
      // Field values come from the newest version seen; ties go to the later snapshot.
      const newer = !prev || (r.updatedAtUtc ?? "") >= (prev.updatedAtUtc ?? "");
      const base = newer || !prev ? r : null;
      const next: RoadEvent = {
        id: r.id,
        type: base ? r.type : prev!.type,
        recordType: base ? r.recordType : prev!.recordType,
        severity: base ? r.severity : prev!.severity,
        segmentIds: prev?.segmentIds ?? [],
        road: base ? r.road : prev!.road,
        direction: base ? r.direction : prev!.direction,
        position: base ? r.position : prev!.position,
        operationalLanes: base ? r.operationalLanes : prev!.operationalLanes,
        description: base ? r.description : prev!.description,
        version: base ? r.version : prev!.version,
        updatedAtUtc: max(prev?.updatedAtUtc ?? null, r.updatedAtUtc),
        startedAtUtc: prev ? min(prev.startedAtUtc, start) : start,
        endedAtUtc: null,
        endReason: null,
        plannedEndUtc: null,
        firstSeenUtc: prev ? min(prev.firstSeenUtc, snap.atUtc) : snap.atUtc,
        lastSeenUtc: prev ? (max(prev.lastSeenUtc, snap.atUtc) as string) : snap.atUtc,
      };
      if (feedEnded) {
        next.endedAtUtc = r.endedAtUtc;
        next.endReason = "feed";
      } else if (prev?.endReason === "feed" && !newer) {
        next.endedAtUtc = prev.endedAtUtc;
        next.endReason = "feed";
      } else {
        next.plannedEndUtc = r.endedAtUtc;
      }
      byId.set(r.id, next);
    }
  }

  const newest = sorted.at(-1);
  if (newest) {
    const present = new Set(newest.records.map((r) => r.id));
    for (const e of byId.values()) {
      if (e.endedAtUtc === null && !present.has(e.id) && e.lastSeenUtc < newest.atUtc) {
        e.endedAtUtc = e.lastSeenUtc;
        e.endReason = "disappeared";
      }
    }
  }

  return [...byId.values()].sort((a, b) => a.startedAtUtc.localeCompare(b.startedAtUtc) || a.id.localeCompare(b.id));
}

/** Storage month of an event: the month it started, in UTC ("2026-12"). */
export const eventMonth = (e: Pick<RoadEvent, "startedAtUtc">) => e.startedAtUtc.slice(0, 7);
