"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useLang } from "../lib/i18n";
import { PARTS, setPart, useParts } from "../lib/parts";
import { setTheme, useTheme } from "../lib/theme";
import { Choice } from "./Board";
import { Icon } from "./Icons";

/** Look, language and the parts of the app a person wants to see. */
export function Settings({ onClose }: { onClose: () => void }) {
  const { t, lang, setLang } = useLang();
  const dialog = useRef<HTMLDialogElement>(null);
  const theme = useTheme();
  const parts = useParts();
  useEffect(() => {
    dialog.current!.showModal();
    dialog.current!.focus(); // not the first button: that would draw a ring around it
  }, []);
  const name = { state: t.stateLong, ferries: t.ferries, transit: t.transit, stats: t.navStats, tolls: t.navTolls };
  return createPortal(
    <dialog
      ref={dialog}
      tabIndex={-1}
      className="layers settings"
      aria-label={t.settings}
      onClose={onClose}
      onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()}
      onClick={(e) => e.target === e.currentTarget && dialog.current!.close()}
    >
      <div className="layers-in">
        <div className="layers-head">
          <h2>{t.settings}</h2>
          <button className="icon-btn" onClick={() => dialog.current!.close()} aria-label={t.close} title={t.close}>
            <Icon name="close" />
          </button>
        </div>
        <h3>{t.theme}</h3>
        <Choice label={t.theme} name="theme" options={[["auto", t.themeAuto], ["light", t.themeLight], ["dark", t.themeDark]] as const} value={theme} onChange={setTheme} />
        <h3>{t.languageLabel}</h3>
        <Choice label={t.languageLabel} name="lang" options={[["hr", "Hrvatski"], ["en", "English"]] as const} value={lang} onChange={setLang} />
        <fieldset>
          <legend>{t.partsShown}</legend>
          <div className="toggles">
            {PARTS.map((p) => (
              <label key={p}>
                <input type="checkbox" checked={parts[p]} onChange={(e) => setPart(p, e.target.checked)} />
                {name[p]}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="muted small">{t.partsNote}</p>
      </div>
    </dialog>,
    document.body,
  );
}
