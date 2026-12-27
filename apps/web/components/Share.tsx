"use client";

import { useState } from "react";
import { useLang } from "../lib/i18n";
import { Icon } from "./Icons";

/** Opens the phone's own share sheet; on computers it copies the link. `path` defaults to the page as it stands. */
export function ShareButton({ title, path, small = false }: { title: string; path?: string; small?: boolean }) {
  const { t, lang } = useLang();
  const [state, setState] = useState<"copied" | "failed" | null>(null);
  const share = async () => {
    const u = new URL(path ?? location.href, location.origin);
    if (lang === "en") u.searchParams.set("lang", "en");
    const url = u.href;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title, url });
      } catch {
        // Closed without choosing anyone.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState(null), 2500);
  };
  const said = state === "copied" ? t.linkCopied : state === "failed" ? t.linkFailed : null;
  return (
    <button className={small ? "icon-btn share" : "btn with-icon"} onClick={share} aria-label={small ? t.share : undefined} title={small ? t.share : undefined}>
      <Icon name={state === "copied" ? "check" : "share"} size={20} />
      {small ? <span className="sr-only" role="status">{said}</span> : <span role="status">{said ?? t.share}</span>}
    </button>
  );
}
