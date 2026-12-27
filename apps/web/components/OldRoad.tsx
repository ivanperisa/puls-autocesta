"use client";

import { useEffect, useState } from "react";
import type { Segment } from "../lib/data";
import { duration, eur, num } from "../lib/format";
import { useLang } from "../lib/i18n";
import { loadOldRoad, type OldTrip } from "../lib/oldroad";

/** The state road beside the trip: undefined while loading, null when there is none. */
export function useOldRoad(legs: Segment[] | null): OldTrip | null | undefined {
  const [trip, setTrip] = useState<OldTrip | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    setTrip(undefined);
    if (legs?.length) void loadOldRoad(legs).then((x) => current && setTrip(x));
    return () => {
      current = false;
    };
  }, [legs]);
  return trip;
}

type Props = { old: OldTrip | null | undefined; km: number; s: number; toll: number; roads: string[] };

/** Motorway or old road: the two ways as road signs, green and blue, with what each costs in time and money. */
export function OldRoad({ old, km, s, toll, roads }: Props) {
  const { t, lang } = useLang();
  if (old === undefined) return null;
  const longer = old ? old.s - s : 0;
  const ways = old ? [{ key: "new", roads, km, s, toll, name: t.motorway }, { key: "old", roads: old.roads, km: old.km, s: old.s, toll: 0, name: t.oldRoad }] : [];
  const longest = Math.max(...ways.map((w) => w.s));
  return (
    <section>
      <h3>{t.versus}</h3>
      {!old ? (
        <p className="muted">{t.versusNone}</p>
      ) : (
        <>
          <ul className="ways">
            {ways.map((w) => (
              <li key={w.key} className={`way-${w.key}`}>
                <div className="way-head">
                  <span className="way-name">
                    {w.name}
                    {w.roads.map((r) => (
                      <span key={r} className="shield">
                        {r}
                      </span>
                    ))}
                  </span>
                  <span className="row-value">{eur(w.toll, lang)}</span>
                </div>
                <div className="bar" aria-hidden>
                  <span style={{ width: `${(w.s / longest) * 100}%` }} />
                </div>
                <div className="muted small">
                  {duration(w.s, lang)}, {num(w.km, lang)} km
                </div>
              </li>
            ))}
          </ul>
          <p>{longer > 0 ? (toll > 0 ? t.versusSaves(eur(toll, lang), duration(longer, lang), eur(toll / (longer / 3600), lang)) : t.versusFree(duration(longer, lang))) : t.versusFaster}</p>
          {old.busiest && <p className="small">{t.versusTraffic(old.busiest.road, num(old.busiest.vph, lang), old.busiest.speed === null ? null : num(old.busiest.speed, lang))}</p>}
          {old.works.length > 0 && (
            <details>
              <summary>
                {t.oldRoadWorks} <span className="muted">{old.works.length}</span>
              </summary>
              {old.works.map((w) => (
                <p key={`${w.road}${w.hr}`} className="small warn">
                  {w.road}: <span lang="hr">{w.hr}</span>
                </p>
              ))}
            </details>
          )}
          <p className="muted small">{t.versusNote}</p>
        </>
      )}
    </section>
  );
}
