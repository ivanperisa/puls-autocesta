"use client";

import type { CSSProperties, ReactNode } from "react";
import { LangButton } from "./Header";
import { ShareButton } from "./Share";

/** The motorway sign at the top of every screen: what is shown and the answer. */
export function Board({ title, share, children, className = "" }: { title?: ReactNode; /** Text that goes with a shared link to this page. */ share?: string; children?: ReactNode; className?: string }) {
  return (
    <div className={`board ${className}`}>
      {title !== undefined && (
        <div className="board-head">
          <h1>{title}</h1>
          {share && <ShareButton title={share} small />}
          <LangButton />
        </div>
      )}
      {children}
    </div>
  );
}

/** The amount rolls to its new value like the display at a toll booth. */
export function Odometer({ text }: { text: string }) {
  const chars = [...text];
  return (
    <div className="amount">
      <p className="sr-only" aria-live="polite">
        {text}
      </p>
      <p className="odometer" aria-hidden style={{ "--n": chars.length } as CSSProperties}>
        {chars.map((c, i) =>
          /\d/.test(c) ? (
            // Counted from the right, so cents stay cents when the amount gets longer.
            <span key={`d${chars.length - i}`} className="digit">
              <span style={{ transform: `translateY(${-10 * Number(c)}%)` }}>
                {[..."0123456789"].map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </span>
            </span>
          ) : (
            <span key={`c${chars.length - i}`}>{c}</span>
          ),
        )}
      </p>
    </div>
  );
}

/** One choice out of a few, the same control on every screen. */
export function Choice<T extends string>({ label, name, options, value, onChange }: { label: string; name: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <fieldset className="seg" style={{ "--i": options.findIndex(([v]) => v === value), "--n": options.length } as CSSProperties}>
      <legend className="sr-only">{label}</legend>
      {options.map(([v, text]) => (
        <label key={v}>
          <input type="radio" name={name} value={v} checked={v === value} onChange={() => onChange(v)} />
          {text}
        </label>
      ))}
    </fieldset>
  );
}
