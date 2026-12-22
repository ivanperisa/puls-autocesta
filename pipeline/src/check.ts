import type { NowFile } from "@puls/shared";
import { snapshotTime } from "./hourly";
import { getJson, type Store } from "./store";

/** Raw counter data older than this means collection has stopped. */
export const COLLECTION_LATE_MS = 2 * 3_600_000;
/** The published statistics run hourly at :17; older than this means processing has stopped. */
export const PUBLISH_LATE_MS = 2 * 3_600_000;

const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Problems that need a person: empty when collection and publishing are on time. */
export async function lateness(raw: Store, pub: Store, now: Date): Promise<string[]> {
  const problems: string[] = [];
  const nowMs = now.getTime();
  let newest: number | null = null;
  for (const d of [nowMs, nowMs - 86_400_000]) {
    for (const { key } of await raw.list(`xml/traffic/${isoDate(d)}/`)) {
      const iso = snapshotTime(key);
      const t = iso ? Date.parse(iso) : null;
      if (t !== null && (newest === null || t > newest)) newest = t;
    }
    if (newest !== null) break;
  }
  if (newest === null) problems.push("collection: no counter snapshot in the last day");
  else if (nowMs - newest > COLLECTION_LATE_MS) problems.push(`collection: newest counter snapshot is ${new Date(newest).toISOString()}`);

  const published = await getJson<NowFile>(pub, "now.json");
  if (!published) problems.push("publishing: now.json is missing");
  else if (nowMs - Date.parse(published.generatedAtUtc) > PUBLISH_LATE_MS) problems.push(`publishing: now.json was generated at ${published.generatedAtUtc}`);
  return problems;
}
