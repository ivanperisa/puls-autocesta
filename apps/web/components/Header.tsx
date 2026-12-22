"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { NowFile, Status } from "@puls/shared";
import { load } from "../lib/data";
import { ago, time } from "../lib/format";
import { useLang } from "../lib/i18n";

/** Collection runs every 5 minutes; hourly statistics run at :17. */
const COLLECTION_LATE_MS = 20 * 60_000;
const STATS_LATE_MS = 2.5 * 3_600_000;

export function Header() {
  const { t, lang, setLang } = useLang();
  const path = usePathname();
  const [status, setStatus] = useState<Status | null>(null);
  const [now, setNow] = useState<NowFile | null>(null);
  useEffect(() => {
    const tick = () => {
      load.status(true).then(setStatus);
      load.now(true).then(setNow);
    };
    tick();
    const id = setInterval(tick, 5 * 60_000);
    return () => clearInterval(id);
  }, []);
  const links = [
    ["/", t.navMap],
    ["/statistika/", t.navStats],
    ["/cestarina/", t.navTolls],
    ["/o-podacima/", t.navAbout],
  ] as const;
  const lastFetch = status?.sources.traffic?.lastSnapshotUtc ?? null;
  const collectionLate = status && (!lastFetch || Date.now() - Date.parse(lastFetch) > COLLECTION_LATE_MS);
  const statsLate = now?.hourUtc && Date.now() - Date.parse(now.hourUtc) > STATS_LATE_MS + 3_600_000;
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">
          <span className="pulse" aria-hidden />
          <span className="brand-name">{t.appName}</span>
        </Link>
        <nav aria-label="Glavni izbornik">
          {links.map(([href, label]) => (
            <Link key={href} href={href} className={path === href || (href !== "/" && path?.startsWith(href)) ? "active" : ""} aria-current={path === href ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <button className="lang" onClick={() => setLang(lang === "hr" ? "en" : "hr")} lang={lang === "hr" ? "en" : "hr"}>
          {t.langSwitch}
        </button>
      </header>
      {(collectionLate || statsLate) && (
        <div className="banner" role="status">
          {collectionLate ? t.collectionStale(lastFetch ? `${time(lastFetch, lang, true)} (${ago(lastFetch, lang)})` : "–") : t.stale(`${time(now!.hourUtc, lang, true)} (${ago(now!.hourUtc, lang)})`)}
        </div>
      )}
    </>
  );
}
