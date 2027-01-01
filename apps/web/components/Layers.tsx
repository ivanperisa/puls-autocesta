"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useLang } from "../lib/i18n";
import { Icon } from "./Icons";

export type LayerItem = { key: string; label: string; on: boolean; count?: number | null; toggle: () => void };
export type LayerGroup = { title: string; items: LayerItem[]; extra?: ReactNode };

/** What the map shows, in one place: opened from the button on the map. */
export function Layers({ groups, note, onReset, onClose }: { groups: LayerGroup[]; note?: string; onReset?: () => void; onClose: () => void }) {
  const { t } = useLang();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current!.showModal();
    dialog.current!.focus(); // not the first button: that would draw a ring around it
  }, []);
  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      className="layers"
      aria-label={t.layers}
      onClose={onClose}
      onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()}
      onClick={(e) => e.target === e.currentTarget && dialog.current!.close()}
    >
      <div className="layers-in">
        <div className="layers-head">
          <h2>{t.layers}</h2>
          <button className="icon-btn" onClick={() => dialog.current!.close()} aria-label={t.close} title={t.close}>
            <Icon name="close" />
          </button>
        </div>
        {groups.map((g) => (
          <fieldset key={g.title}>
            <legend>{g.title}</legend>
            <div className="toggles">
              {g.items.map((i) => (
                <label key={i.key}>
                  <input type="checkbox" checked={i.on} onChange={i.toggle} />
                  {i.label}
                  {i.count ? <span className="muted">{i.count}</span> : null}
                </label>
              ))}
            </div>
            {g.extra}
          </fieldset>
        ))}
        {note && <p className="muted small">{note}</p>}
        {onReset && (
          <button className="link layers-reset" onClick={onReset}>
            {t.layersReset}
          </button>
        )}
      </div>
    </dialog>
  );
}
