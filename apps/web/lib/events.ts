import type { PublicEvent } from "@puls/shared";

/** The feed calls all of these a closure; a driver needs to know which one it is. */
export type EventKind = PublicEvent["type"] | "partial" | "exit";

const EXIT = /(izlazn|ulazn|silazn|pristupn)\S*\s+(krak|trak|ramp)|zatvoren\S*\s+(je\s+)?(izlaz|ulaz)\b/i;
const PARTIAL = /osim osobnih|rizičn|teretn\S* (vozil|automobil)|autobus\S* na kat|vozila s prikolic/i;
const ALL = /zabrana prometa za sva vozila(?! osim)/i;

export function eventKind(e: { type: PublicEvent["type"]; description: { hr: string | null } }): EventKind {
  if (e.type !== "closure") return e.type;
  const text = e.description.hr ?? "";
  if (EXIT.test(text)) return "exit";
  return PARTIAL.test(text) && !ALL.test(text) ? "partial" : "closure";
}
