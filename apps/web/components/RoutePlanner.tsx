"use client";

import { useEffect, useRef, useState } from "react";
import { load, type Segment } from "../lib/data";
import { duration } from "../lib/format";
import { useLang } from "../lib/i18n";
import { searchStretches, type Road, type Stretch } from "../lib/roads";
import { nearestPlace, searchPlaces, type Place } from "../lib/route";
import { Tools } from "./Header";
import { Icon } from "./Icons";
import { titleCase } from "./Panel";

type Props = {
  kept: { a: Place; b: Place; totalS: number }[];
  places: Place[];
  roads: Road[];
  network: Segment[];
  from: Place | null;
  to: Place | null;
  onChange: (from: Place | null, to: Place | null) => void;
  onStretch: (s: Stretch) => void;
  onStateRoad: (road: string) => void;
  /** The end that the next tap on the map sets. */
  picking: Field | null;
  /** The tapped place is already the other end. */
  pickSame: boolean;
  onPicking: (f: Field | null) => void;
};
export type Field = "from" | "to";

/** Start and destination on the map screen. Folds to one line once both are known. */
export function RoutePlanner({ kept, places, roads, network, from, to, onChange, onStretch, onStateRoad, picking, pickSame, onPicking }: Props) {
  const { t, lang } = useLang();
  const [text, setText] = useState({ from: "", to: "" });
  const [active, setActive] = useState<Field | null>(null);
  const [editing, setEditing] = useState(false);
  const [locating, setLocating] = useState<"busy" | "failed" | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const inputs = { from: useRef<HTMLInputElement>(null), to: useRef<HTMLInputElement>(null) };

  useEffect(() => setText({ from: from?.name ?? "", to: to?.name ?? "" }), [from, to]);

  // A tap on the map or the list closes the suggestions.
  useEffect(() => {
    if (!active && !editing) return;
    const onDown = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      setActive(null);
      setEditing(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [active, editing]);

  const chosen = { from, to };
  const query = active ? text[active] : "";
  const typed = active !== null && query !== "" && query !== chosen[active]?.name;
  const found = typed ? searchPlaces(places, query).slice(0, 6) : [];
  // Before a trip is entered, the first field also finds single segments.
  const stretches = typed && active === "from" && !to ? searchStretches(roads, query).slice(0, 4) : [];

  // "D8" or "DC8": the roads themselves are only fetched when someone asks for one.
  const number = typed && active === "from" && !to ? /^dc?\s*(\d+)$/i.exec(query.trim())?.[1] : undefined;
  const [stateRoads, setStateRoads] = useState<string[]>([]);
  useEffect(() => {
    if (number && !stateRoads.length) void load.stateNetwork().then((n) => n && setStateRoads(Object.keys(n.roads)));
  }, [number, stateRoads.length]);
  const numbered = number ? stateRoads.filter((r) => r.slice(1).startsWith(number)).slice(0, 5) : [];

  const set = (field: Field, place: Place | null) => {
    const next = { from, to, [field]: place };
    onChange(next.from, next.to);
    setText((x) => ({ ...x, [field]: place?.name ?? "" }));
    const other = field === "from" ? "to" : "from";
    if (place && !next[other]) {
      inputs[other].current?.focus();
      return;
    }
    if (place) {
      setActive(null);
      setEditing(false);
      inputs[field].current?.blur();
    }
  };
  const locate = () => {
    setLocating("busy");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const place = nearestPlace(places, network, { lat: p.coords.latitude, lon: p.coords.longitude });
        setLocating(place ? null : "failed");
        if (place) set("from", place);
      },
      () => setLocating("failed"),
      { timeout: 10_000, maximumAge: 300_000 },
    );
  };

  if (picking) {
    const row = (f: Field) => (
      <div className={`search-row pick-row${picking === f ? " pick-now" : ""}`}>
        <span className={`end end-${f}`} aria-hidden />
        <span className="pick-text">{picking === f ? (pickSame ? t.pickSame : f === "from" ? t.pickFrom : t.pickTo) : (chosen[f]?.name ?? (f === "from" ? t.routeFrom : t.routeTo))}</span>
        {f === "to" && (
          <button className="pick-stop" onClick={() => onPicking(null)}>
            {t.pickStop}
          </button>
        )}
      </div>
    );
    return (
      <div className="board search picking" ref={box} role="status">
        {row("from")}
        {row("to")}
      </div>
    );
  }

  if (from && to && !editing)
    return (
      <div className="board search folded" ref={box}>
        <button className="trip" onClick={() => setEditing(true)} aria-label={`${from.name} – ${to.name}. ${t.routeEdit}`}>
          <Icon name="route" size={20} />
          <span>
            {from.name} <span aria-hidden>→</span> {to.name}
          </span>
        </button>
        <button className="icon-btn" onClick={() => onChange(to, from)} aria-label={t.routeSwap} title={t.routeSwap}>
          <Icon name="swap" size={20} />
        </button>
        <button className="icon-btn" onClick={() => onChange(null, null)} aria-label={t.routeClear} title={t.routeClear}>
          <Icon name="close" size={20} />
        </button>
      </div>
    );

  const startPicking = (f: Field) => {
    setActive(null);
    setEditing(false);
    (document.activeElement as HTMLElement | null)?.blur();
    onPicking(f);
  };

  const field = (f: Field) => (
    <div className="search-row">
      <span className={`end end-${f}`} aria-hidden />
      <input
        ref={inputs[f]}
        role="combobox"
        aria-expanded={active === f && found.length > 0}
        aria-controls="route-options"
        aria-label={f === "from" ? t.routeFrom : t.routeTo}
        placeholder={f === "from" ? t.routeFrom : t.routeTo}
        value={text[f]}
        onFocus={(e) => {
          setActive(f);
          e.currentTarget.select();
        }}
        onChange={(e) => {
          setText({ ...text, [f]: e.target.value });
          setLocating(null);
          if (e.target.value === "" && chosen[f]) set(f, null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && numbered[0]) {
            setText({ ...text, from: "" });
            setActive(null);
            e.currentTarget.blur();
            onStateRoad(numbered[0]);
          } else if (e.key === "Enter" && found[0]) set(f, found[0]);
          if (e.key === "Escape") {
            e.stopPropagation();
            setActive(null);
            setEditing(false);
            e.currentTarget.blur();
          }
        }}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
      />
      {f === "from" ? (
        <Tools />
      ) : !from && !to ? (
        <button className="pick-start" onClick={() => startPicking("from")}>
          <Icon name="pin" size={18} />
          {t.pickOnMap}
        </button>
      ) : (
        <button className="icon-btn" onClick={() => onChange(to, from)} aria-label={t.routeSwap} title={t.routeSwap}>
          <Icon name="swap" size={20} />
        </button>
      )}
    </div>
  );

  return (
    <div className="board search" ref={box}>
      {field("from")}
      {field("to")}
      {(typed || (active !== null && !chosen[active]) || (active !== null && query === "") || (active !== null && editing)) && (
        <ul className="search-results" id="route-options">
          {active !== null && !typed && (
            <li>
              <button onClick={() => startPicking(active)}>
                <span className="seg-label">
                  <Icon name="pin" size={20} />
                  {t.pickThis}
                </span>
              </button>
            </li>
          )}
          {active === "from" && query === "" && (
            <li>
              <button onClick={locate} disabled={locating === "busy"}>
                <span className="seg-label">
                  <Icon name="locate" size={20} />
                  {locating === "busy" ? t.locating : locating === "failed" ? t.locateFailed : t.myLocation}
                </span>
              </button>
            </li>
          )}
          {active === "from" &&
            query === "" &&
            kept.map(({ a, b, totalS }) => (
              <li key={`${a.name}|${b.name}`}>
                <button
                  onClick={() => {
                    setActive(null);
                    onChange(a, b);
                  }}
                >
                  <span className="seg-label">
                    <Icon name="star" size={20} />
                    {a.name} → {b.name}
                    <span className="muted small">{duration(totalS, lang)}</span>
                  </span>
                </button>
              </li>
            ))}
          {found.map((p) => (
            <li key={p.name}>
              <button onClick={() => set(active!, p)}>
                <span className="seg-label">
                  {p.name}
                  <span className="muted small">{p.off ? t.viaExit(titleCase(p.nodes[0]!)) : p.roads.join(", ")}</span>
                </span>
              </button>
            </li>
          ))}
          {stretches.map(({ road, stretch }) => (
            <li key={stretch.key}>
              <button
                onClick={() => {
                  setText({ ...text, from: "" });
                  setActive(null);
                  onStretch(stretch);
                }}
              >
                <span className="seg-label">
                  <span className="shield">{road}</span>
                  <span>
                    {titleCase(stretch.from)} – {titleCase(stretch.to)}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {numbered.map((r) => (
            <li key={r}>
              <button
                onClick={() => {
                  setText({ ...text, from: "" });
                  setActive(null);
                  onStateRoad(r);
                }}
              >
                <span className="seg-label">
                  <span className="shield shield-state">{r}</span>
                  {t.stateRoad}
                </span>
              </button>
            </li>
          ))}
          {typed && found.length + stretches.length + numbered.length === 0 && <li className="muted search-none">{t.placeNone}</li>}
        </ul>
      )}
    </div>
  );
}
