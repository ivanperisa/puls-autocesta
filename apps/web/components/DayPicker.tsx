"use client";

import { addDays, localParts } from "@puls/shared";
import { date } from "../lib/format";
import { useLang } from "../lib/i18n";
import { Icon } from "./Icons";

/** One day back or forward, or any day from the calendar. */
export function DayPicker({ value, min, max, onChange }: { value: string; min: string; max: string; onChange: (d: string) => void }) {
  const { t, lang } = useLang();
  const today = localParts(new Date()).date;
  const near = value === today ? t.today : value === addDays(today, -1) ? t.yesterday : null;
  return (
    <div className="day">
      <button className="icon-btn" onClick={() => onChange(addDays(value, -1))} disabled={value <= min} aria-label={t.dayBefore} title={t.dayBefore}>
        <Icon name="back" size={20} />
      </button>
      <label>
        <span aria-hidden>{near ? `${near}, ${date(value, lang)}` : date(value, lang, true)}</span>
        <input
          type="date"
          aria-label={t.dayPick}
          value={value}
          min={min}
          max={max}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker();
            } catch {
              // Older browsers open it on their own.
            }
          }}
          onChange={(e) => {
            const d = e.target.value;
            if (d) onChange(d < min ? min : d > max ? max : d);
          }}
        />
      </label>
      <button className="icon-btn next" onClick={() => onChange(addDays(value, 1))} disabled={value >= max} aria-label={t.dayAfter} title={t.dayAfter}>
        <Icon name="back" size={20} />
      </button>
    </div>
  );
}
