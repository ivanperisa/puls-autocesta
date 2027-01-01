"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLang } from "../lib/i18n";
import { searchPlaces, surePlace, type Place } from "../lib/route";

/** A toll station by typing: its own name, its junction or a town near it. `options` map each name to a station. */
export function StationField({ label, value, options, onChange }: { label: string; value: string; options: (Place & { station: string })[]; onChange: (station: string) => void }) {
  const { t } = useLang();
  const [text, setText] = useState<string | null>(null);
  const list = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const open = text !== null;

  /** Leaving without a tap on the list: a clear name counts. */
  const leave = () => {
    const sure = text ? surePlace(options, text) : null;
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

  const found = useMemo(() => {
    const all = text ? searchPlaces(options, text) : options.filter((o) => o.name === o.station);
    const seen = new Set<string>();
    return (all as typeof options).filter((o) => !seen.has(o.station) && seen.add(o.station));
  }, [options, text]);
  const pick = (station: string) => {
    onChange(station);
    setText(null);
    input.current?.blur();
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
            setText("");
            e.currentTarget.select();
          }}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && text && found[0]) pick(found[0].station);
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
          {found.map((o) => (
            <li key={o.station}>
              <button onClick={() => pick(o.station)}>
                <span className="seg-label">
                  {o.name}
                  {o.name !== o.station && <span className="muted small">{o.station}</span>}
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
