"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { NowFile } from "@puls/shared";
import { load } from "../lib/data";
import { ago, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { Icon } from "./Icons";

/** Hourly statistics cover complete hours and can start late; past this something is wrong. */
const STATS_LATE_MS = 4 * 3_600_000;

export function LangButton() {
  const { t, lang, setLang } = useLang();
  const other = lang === "hr" ? "en" : "hr";
  return (
    <button className="lang" onClick={() => setLang(other)} lang={other} aria-label={t.langSwitch}>
      {other.toUpperCase()}
    </button>
  );
}

/** Top bar on wide screens, tab bar at the thumb on phones. The map page hides the top bar on phones. */
export function Header() {
  const { t, lang } = useLang();
  const path = usePathname() ?? "/";
  const [now, setNow] = useState<NowFile | null>(null);
  useEffect(() => {
    const tick = () => void load.now(true).then(setNow);
    tick();
    const id = setInterval(tick, 5 * 60_000);
    return () => clearInterval(id);
  }, []);
  const links = [
    ["/", t.navMap, "map"],
    ["/statistika/", t.navStats, "stats"],
    ["/cestarina/", t.navTolls, "toll"],
    ["/o-podacima/", t.navAbout, "about"],
  ] as const;
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href.slice(0, -1)));
  const late = now?.hourUtc && Date.now() - Date.parse(now.hourUtc) > STATS_LATE_MS;
  return (
    <>
      <header className={path === "/" ? "topbar on-map" : "topbar"}>
        <Link href="/" className="brand">
          {t.appName}
        </Link>
        <LangButton />
      </header>
      <nav className="tabs" aria-label={t.navLabel}>
        {links.map(([href, label, icon]) => (
          <Link key={href} href={href} aria-current={active(href) ? "page" : undefined}>
            <Icon name={icon} />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
      {late && (
        <div className="banner" role="status">
          {t.stale(`${time(now!.hourUtc, lang, true)} (${ago(now!.hourUtc, lang)})`)}
        </div>
      )}
    </>
  );
}
