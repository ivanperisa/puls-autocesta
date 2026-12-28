"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { addDays, type DayFile } from "@puls/shared";
import { load, type Segment } from "../lib/data";
import { date, num } from "../lib/format";
import { useLang } from "../lib/i18n";
import { weekOf } from "../lib/week";
import { RowBones } from "./Skeleton";

const DAYS = 7;

/** The seven days up to `last`: how much was driven and where traffic stood. */
export function Week({ last, first, segments, road, name, link }: { last: string; first: string; segments: Segment[]; road: string | null; name: (id: string) => string; link: (id: string) => string }) {
  const { t, lang } = useLang();
  const [days, setDays] = useState<DayFile[] | null>(null);
  useEffect(() => {
    let mine = true;
    const dates = Array.from({ length: DAYS }, (_, i) => addDays(last, i + 1 - DAYS)).filter((d) => d >= first);
    void Promise.all(dates.map((d) => load.day(d))).then((list) => mine && setDays(list.flatMap((d) => d ?? [])));
    return () => {
      mine = false;
    };
  }, [last, first]);
  const week = useMemo(() => days && weekOf(days, segments), [days, segments]);
  if (!week) return <RowBones n={7} />;
  if (week.days.length < 3) return null;
  const top = Math.max(...week.days.map((d) => d.km));
  return (
    <section>
      <h3>{t.week}</h3>
      <p className="muted">{t.weekNote(date(week.days[0]!.date, lang), date(week.days.at(-1)!.date, lang))}</p>
      <h4>{t.weekDriven}</h4>
      <ul className="week-days">
        {week.days.map((d) => (
          <li key={d.date} className={d.km === top ? "top" : ""}>
            <span>{date(d.date, lang, true)}</span>
            <span className="bar" aria-hidden>
              <span style={{ width: `${(d.km / top) * 100}%` }} />
            </span>
            <strong>{num(d.km / 1e6, lang, 1)}</strong>
          </li>
        ))}
      </ul>
      <h4>{t.weekJams}</h4>
      {week.jams.length === 0 ? (
        <p className="muted">{road ? t.weekNoJamsOn(road) : t.weekNoJams}</p>
      ) : (
        <>
          <ol className="week-jams">
            {week.jams.map((j) => (
              <li key={`${j.id}${j.date}${j.from}`}>
                <span>
                  <Link prefetch={false} href={link(j.id)}>
                    {name(j.id)}
                  </Link>
                  <span className="muted small row-note">{t.weekWhen(date(j.date, lang, true), j.from, j.to, num(j.slowest, lang))}</span>
                </span>
                <strong>{num(j.lostH, lang)} h</strong>
              </li>
            ))}
          </ol>
          <p className="muted small">{t.weekLost}</p>
        </>
      )}
    </section>
  );
}
