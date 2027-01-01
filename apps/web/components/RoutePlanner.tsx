"use client";

import { useEffect, useRef, useState } from "react";
import { load, type Segment } from "../lib/data";
import { duration } from "../lib/format";
import { useLang } from "../lib/i18n";
import { searchStretches, type Road, type Stretch } from "../lib/roads";
import { nearestPlace, searchPlaces, surePlace, type Place } from "../lib/route";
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

  // Each field follows its own end, so choosing one never wipes what is typed in the other.
  const fromName = from?.name ?? "";
  const toName = to?.name ?? "";
  useEffect(() => setText((x) => ({ ...x, from: fromName })), [fromName]);
  useEffect(() => setText((x) => ({ ...x, to: toName })), [toName]);
  // Typed before the page was ready: the field holds it, React does not know yet.
  const early = useRef<{ from: string; to: string } | null>(null);
  const keep = (f: Field) => (el: HTMLInputElement | null) => {
    inputs[f].current = el;
    if (el && el.value && !early.current?.[f] && text[f] === "") early.current = { from: "", to: "", ...early.current, [f]: el.value };
  };
  useEffect(() => {
    const typedEarly = early.current;
    if (!typedEarly) return;
    setText((x) => ({ from: x.from || typedEarly.from, to: x.to || typedEarly.to }));
    const f = (["from", "to"] as const).find((k) => inputs[k].current === document.activeElement);
    if (f) setActive(f);
  }, []);

  /** The state as of this very moment: a tap can come before the next render. */
  const latest = useRef({ from, to, text });
  latest.current = { from, to, text };
  /** Leaving a field without a tap on the list: a clear name counts, an unclear one waits. */
  const settle = (f: Field) => {
    const { from, to, text } = latest.current;
    const old = f === "from" ? from : to;
    if (text[f] === (old?.name ?? "")) return;
    const place = surePlace(places, text[f]) ?? old;
    if (!place) return;
    const next = { from, to, [f]: place };
    const words = { ...text, [f]: place.name };
    latest.current = { ...next, text: words };
    setText(words);
    if (place !== old) onChange(next.from, next.to);
  };
  const settling = useRef(settle);
  settling.current = settle;
  /** Enter pressed before the places were loaded. */
  const entered = useRef<Field | null>(null);
  const setting = useRef<(f: Field, p: Place) => void>(() => {});
  // Typed before the places were loaded.
  useEffect(() => {
    if (!places.length) return;
    const f = entered.current;
    entered.current = null;
    const first = f && searchPlaces(places, latest.current.text[f])[0];
    if (f && first) setting.current(f, first);
    else for (const f of ["from", "to"] as const) if (f !== active) settling.current(f);
  }, [places]);

  // A tap on the map or the list closes the suggestions.
  useEffect(() => {
    if (!active && !editing) return;
    const onDown = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      if (active) settling.current(active);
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
    const { from, to, text } = latest.current;
    const next = { from, to, [field]: place };
    const words = { ...text, [field]: place?.name ?? "" };
    latest.current = { ...next, text: words };
    onChange(next.from, next.to);
    setText(words);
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
  setting.current = set;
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
        ref={keep(f)}
        role="combobox"
        aria-expanded={active === f && found.length > 0}
        aria-controls="route-options"
        aria-label={f === "from" ? t.routeFrom : t.routeTo}
        placeholder={f === "from" ? t.routeFrom : t.routeTo}
        value={text[f]}
        onFocus={(e) => {
          settle(f === "from" ? "to" : "from");
          setActive(f);
          e.currentTarget.select();
        }}
        onChange={(e) => {
          setText({ ...text, [f]: e.target.value });
          setLocating(null);
          entered.current = null;
          if (e.target.value === "" && chosen[f]) set(f, null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && numbered[0]) {
            setText({ ...text, from: "" });
            setActive(null);
            e.currentTarget.blur();
            onStateRoad(numbered[0]);
          } else if (e.key === "Enter" && found[0]) set(f, found[0]);
          else if (e.key === "Enter" && !places.length) entered.current = f;
          if (e.key === "Escape") {
            e.stopPropagation();
            setText({ ...text, [f]: chosen[f]?.name ?? "" });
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
      {f === "from" && !from && !to && (
        <button className="icon-btn idle-pick" onClick={() => startPicking("from")} aria-label={t.pickOnMap} title={t.pickOnMap}>
          <Icon name="pin" size={20} />
        </button>
      )}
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

  const waiting = active === null && places.length > 0 ? (["from", "to"] as const).find((f) => text[f] !== "" && !chosen[f]) : undefined;

  // On phones one row until someone taps it; the styles do the folding, so the page never jumps.
  const idle = !from && !to && !text.from && !text.to && !active;

  return (
    <div className={`board search${idle ? " idle" : ""}`} ref={box}>
      {idle && (
        <span className="idle-hint" aria-hidden>
          <Icon name="route" size={20} />
          {t.planTrip}
        </span>
      )}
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
          {typed && found.length + stretches.length + numbered.length === 0 && <li className="muted search-none">{places.length ? t.placeNone : t.placesLoading}</li>}
        </ul>
      )}
      {waiting && (
        <ul className="search-results">
          <li>
            <button onClick={() => inputs[waiting].current?.focus()}>
              <span className="seg-label">{t.placeWhich(text[waiting])}</span>
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
