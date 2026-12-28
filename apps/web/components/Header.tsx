"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { NowFile } from "@puls/shared";
import { load } from "../lib/data";
import { ago, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { toggleTheme, useDark } from "../lib/theme";
import { Icon } from "./Icons";

/** Hourly statistics cover complete hours and can start late; past this something is wrong. */
const STATS_LATE_MS = 4 * 3_600_000;

function LangButton() {
  const { t, lang, setLang } = useLang();
  const other = lang === "hr" ? "en" : "hr";
  return (
    <button className="lang" onClick={() => setLang(other)} lang={other} aria-label={t.langSwitch}>
      {other.toUpperCase()}
    </button>
  );
}

/** Theme and language, in the corner of every screen. */
export function Tools() {
  const { t } = useLang();
  const dark = useDark();
  const label = dark ? t.toLight : t.toDark;
  return (
    <span className="tools">
      <button className="lang" onClick={toggleTheme} aria-label={label} title={label}>
        <Icon name={dark ? "sun" : "moon"} size={20} />
      </button>
      <LangButton />
    </span>
  );
}

/** Top bar on wide screens, tab bar at the thumb on phones. The map page hides the top bar on phones. */
export function Header() {
  const { t, lang } = useLang();
  const path = usePathname() ?? "/";
  const [now, setNow] = useState<NowFile | null>(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const look = () => setOffline(!navigator.onLine);
    look();
    addEventListener("online", look);
    addEventListener("offline", look);
    return () => {
      removeEventListener("online", look);
      removeEventListener("offline", look);
    };
  }, []);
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
      <header className="topbar">
        <Link href="/" scroll={false} className="brand">
          {t.appName}
        </Link>
        <Tools />
      </header>
      <nav className="tabs" aria-label={t.navLabel}>
        {links.map(([href, label, icon]) => (
          <Link key={href} href={href} scroll={false} aria-current={active(href) ? "page" : undefined}>
            <Icon name={icon} />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
      {offline ? (
        <div className="banner" role="status">
          {now?.hourUtc ? t.offlineSince(time(now.hourUtc, lang, true)) : t.offline}
        </div>
      ) : late && (
        <div className="banner" role="status">
          {t.stale(`${time(now!.hourUtc, lang, true)} (${ago(now!.hourUtc, lang)})`)}
        </div>
      )}
    </>
  );
}
