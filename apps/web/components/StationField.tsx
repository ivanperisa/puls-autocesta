"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLang } from "../lib/i18n";
import { surePlace, type Place } from "../lib/route";
import { offeredStations } from "../lib/tolls";
import { Icon } from "./Icons";

type Props = {
  label: string;
  value: string;
  /** Map each name to a station. */
  options: (Place & { station: string })[];
  onChange: (station: string) => void;
  /** The station closest to a position. */
  nearest: (at: { lat: number; lon: number }) => string | null;
};

/** A toll station by typing, as on the map screen: its own name, its junction or a town near it. */
export function StationField({ label, value, options, onChange, nearest }: Props) {
  const { t } = useLang();
  const [text, setText] = useState<string | null>(null);
  const [locating, setLocating] = useState<"busy" | "failed" | null>(null);
  const list = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const open = text !== null;
  const typed = open && text !== "" && text !== value ? text : null;

  /** Leaving without a tap on the list: a clear name counts. */
  const leave = () => {
    const sure = typed ? surePlace(options, typed) : null;
    if (sure && sure.station !== value) onChange(sure.station);
    setText(null);
  };
  const leaving = useRef(leave);
  leaving.current = leave;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && leaving.current();
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);

  const found = useMemo(() => offeredStations(options, typed), [options, typed]);
  const pick = (station: string) => {
    onChange(station);
    setText(null);
    input.current?.blur();
  };
  const locate = () => {
    setLocating("busy");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const station = nearest({ lat: p.coords.latitude, lon: p.coords.longitude });
        setLocating(station ? null : "failed");
        if (station) pick(station);
      },
      () => setLocating("failed"),
      { timeout: 10_000, maximumAge: 300_000 },
    );
  };

  return (
    <div className="station" ref={box} onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && leave()}>
      <label>
        <span>{label}</span>
        <input
          ref={input}
          role="combobox"
          aria-expanded={open}
          aria-controls={list}
          value={text ?? value}
          placeholder={value}
          onFocus={(e) => {
            setText(value);
            setLocating(null);
            e.currentTarget.select();
          }}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              if (typed && found[0]) pick(found[0].station);
              else if (!typed) pick(value);
            }
            if (e.key === "Escape") {
              setText(null);
              e.currentTarget.blur();
            }
          }}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
        />
      </label>
      {open && (
        <ul className="search-results" id={list}>
          {!typed && (
            <li>
              <button onClick={locate} disabled={locating === "busy"}>
                <span className="seg-label">
                  <Icon name="locate" size={20} />
                  {locating === "busy" ? t.locating : locating === "failed" ? t.locateFailed : t.myLocation}
                </span>
              </button>
            </li>
          )}
          {found
            .filter((o) => typed || o.station !== value)
            .map((o) => (
              <li key={o.station}>
                <button onClick={() => pick(o.station)}>
                  <span className="seg-label">
                    {o.name}
                    <span className="muted small">{o.name === o.station ? o.roads.join(", ") : o.off ? t.viaExit(o.station) : o.station}</span>
                  </span>
                </button>
              </li>
            ))}
          {found.length === 0 && <li className="muted search-none">{t.tollStationNone}</li>}
        </ul>
      )}
    </div>
  );
}
