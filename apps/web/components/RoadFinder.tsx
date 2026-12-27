"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { StateNetworkFile } from "@puls/shared";
import { useLang } from "../lib/i18n";
import { ALL_STATE, roadEnds, searchState, siteLabel, stateRoadList } from "../lib/stateroads";
import { Icon } from "./Icons";
import { RowBones } from "./Skeleton";

const MAX_SITES = 12;

type Props = { network: StateNetworkFile | null | undefined; road: string; onRoad: (r: string) => void; /** Also finds single counters where the screen can show them. */ onSite?: (id: string) => void; onClose: () => void };

/** All state roads in one list: too many for buttons, so they come with their ends and a search field. */
export function RoadFinder({ network, road, onRoad, onSite, onClose }: Props) {
  const { t } = useLang();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    dialog.current!.showModal();
  }, []);
  const roads = useMemo(() => (network ? stateRoadList(network) : []), [network]);
  const known = useMemo(() => new Map(roads.map((r) => [r.road, r])), [roads]);
  const sites = useMemo(() => Object.entries(network?.sites ?? {}).map(([id, site]) => ({ id, site })), [network]);
  const typed = query.trim() !== "";
  const found = useMemo(() => (network && typed ? searchState({ network, sites }, query) : null), [network, sites, query, typed]);
  // A place names the roads that pass it.
  const list = !found ? roads.map((r) => r.road) : [...new Set([...found.roads, ...found.sites.flatMap((s) => s.site.road ?? [])])];
  const places = onSite && found ? found.sites.slice(0, MAX_SITES) : [];
  const pick = (go: () => void) => {
    go();
    onClose();
  };
  return (
    <dialog
      ref={dialog}
      className="finder"
      aria-label={t.statePick}
      onClose={onClose}
      onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="finder-in">
        <div className="finder-head">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              if (places[0] && !found?.roads.length) pick(() => onSite!(places[0]!.id));
              else if (list[0] && typed) pick(() => onRoad(list[0]!));
            }}
            placeholder={t.stateSearch}
            aria-label={t.stateSearch}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
          />
          <button className="icon-btn" onClick={onClose} aria-label={t.close} title={t.close}>
            <Icon name="close" />
          </button>
        </div>
        <div className="finder-list">
          {network === undefined && <RowBones n={8} />}
          {network === null && <p className="muted">{t.loadFailed}</p>}
          {network && list.length + places.length === 0 && <p className="muted">{t.stateNotFound}</p>}
          <ul className="rows">
            {!typed && network && (
              <li>
                <button aria-current={road === ALL_STATE || undefined} onClick={() => pick(() => onRoad(ALL_STATE))}>
                  {t.stateAll}
                </button>
              </li>
            )}
            {list.map((r) => (
              <li key={r}>
                <button aria-current={r === road || undefined} onClick={() => pick(() => onRoad(r))}>
                  <span className="finder-road">
                    <span className="shield shield-state">{r}</span>
                    <span>{roadEnds(known.get(r)) ?? <span className="muted">{t.stateNoCounter}</span>}</span>
                  </span>
                  {known.has(r) && <span className="muted small nowrap">{t.stateCounters(known.get(r)!.counters)}</span>}
                </button>
              </li>
            ))}
          </ul>
          {places.length > 0 && (
            <>
              <h3>{t.statePoints}</h3>
              <ul className="rows">
                {places.map((s) => (
                  <li key={s.id}>
                    <button onClick={() => pick(() => onSite!(s.id))}>
                      <span className="finder-road">
                        {s.site.road ? <span className="shield shield-state">{s.site.road}</span> : <span />}
                        <span>{siteLabel(s.site, t.stateCounter)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
