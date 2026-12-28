"use client";

import { useEffect, useState } from "react";
import type { Segment } from "../lib/data";
import { alertSupport, setAlert, useAlert, type AlertSupport } from "../lib/alerts";
import { useLang } from "../lib/i18n";
import type { SavedTrip } from "../lib/trips";
import { Icon } from "./Icons";

/** Asks for a notification when something happens on a trip. */
export function AlertButton({ trip, legs, onOn }: { trip: SavedTrip; legs: Segment[]; onOn: () => void }) {
  const { t, lang } = useLang();
  const on = useAlert(trip);
  const [support, setSupport] = useState<AlertSupport>("no");
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setSupport(alertSupport()), []);
  if (support === "no") return null;
  const press = async () => {
    if (support === "home") return setNote(t.alertsHome);
    setBusy(true);
    const r = await setAlert(trip, on ? null : legs, lang);
    setBusy(false);
    if (r === "ok" && !on) onOn();
    setNote(r === "denied" ? t.alertsDenied : r === "failed" ? t.alertsFailed : on ? null : t.alertsNote);
  };
  return (
    <div className="alert-me">
      <button className="btn with-icon" aria-pressed={on} disabled={busy} onClick={() => void press()}>
        <Icon name="bell" size={20} />
        {on ? t.alertsOff : t.alertsOn}
      </button>
      {note && (
        <p className="small muted" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
