"use client";

import { useEffect, useMemo, useState } from "react";
import { localParts, type TransitLine, type TransitNetwork, type TransitStop, type TransitTimes } from "@puls/shared";
import { getData } from "../lib/data";
import { num } from "../lib/format";
import { useLang } from "../lib/i18n";
import { clock, findTransit, lineRef, nextDepartures, stopRef } from "../lib/transit";
import type { useTransit } from "../lib/useTransit";
import { Choice } from "./Board";
import { Icon } from "./Icons";
import { ShareButton } from "./Share";
import { RowBones } from "./Skeleton";

type Props = { data: ReturnType<typeof useTransit>; onChoose: (ref: string | null) => void; onLayers: () => void };
const LINES = 12;
const SOON_MIN = 15;
const minuteNow = () => ((d) => localParts(d).hour * 60 + d.getMinutes())(new Date());

export function TransitPanel({ data, onChoose, onLayers }: Props) {
  const { t, lang } = useLang();
  const { loaded, operators, op, net, stop, line, mode, setMode } = data;
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  useEffect(() => (setQuery(""), setAll(false)), [op]);
  const found = useMemo(() => (net ? findTransit(net, query) : null), [net, query]);
  if (loaded === undefined) return <RowBones n={7} />;
  if (loaded === null) return <p className="muted">{t.loadFailed}</p>;
  const operator = operators.find((o) => o.id === op);
  if (!operator)
    return (
      <>
        <div data-peek className="ferry-find">
          <h2>{t.transitTitle}</h2>
          <p className="muted small">{t.transitPick}</p>
        </div>
        <ul className="rows">
          {operators.map((o) => (
            <li key={o.id}>
              <button onClick={() => onChoose(o.id)}>
                <span>
                  {o.city ?? t.railway}
                  <span className="muted small row-note">
                    {o.name}
                  </span>
                </span>
                <span className="muted small nowrap">{t.transitCount(num(o.stops, lang), o.city === null)}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="muted small">{t.transitFooter}</p>
      </>
    );
  if (net === undefined || !found) return net === null ? <p className="muted">{t.loadFailed}</p> : <RowBones n={8} />;
  if (net === null) return <p className="muted">{t.loadFailed}</p>;
  if (stop) return <StopPanel key={stop.id} op={operator.id} stop={stop} net={net} onChoose={onChoose} />;
  if (line) return <LinePanel op={operator.id} line={line} net={net} onChoose={onChoose} />;
  const mine = query || !mode ? found.lines : found.lines.filter((l) => l.mode === mode);
  const lines = all || query ? mine : mine.slice(0, LINES);
  return (
    <>
      <div data-peek className="ferry-find">
        <h2>{operator.city ?? t.railway}</h2>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.transitSearch} aria-label={t.transitSearch} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" />
      </div>
      <div className="ferry-find">
        {mode && !query && <Choice label={t.transitMode} name="transit-mode" options={[["tram", t.trams], ["bus", t.buses]] as const} value={mode === "tram" ? "tram" : "bus"} onChange={setMode} />}
        {operator.id === "zet" && (
          <button className="link" onClick={onLayers}>
            {t.cityLayers}
          </button>
        )}
      </div>
      {found.stops.length > 0 && (
        <section>
          <h2>{t.transitStops}</h2>
          <ul className="rows">
            {found.stops.map((s) => (
              <li key={s.id}>
                <button onClick={() => onChoose(stopRef(operator.id, s))}>
                  <span>{s.name}</span>
                  <span className="muted small">{linesText(s, net)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {lines.length > 0 && (
        <section>
          <h2>{t.transitLines}</h2>
          <LineRows op={operator.id} lines={lines} onChoose={onChoose} />
          {lines.length < mine.length && (
            <button className="link" onClick={() => setAll(true)}>
              {t.showAll(mine.length)}
            </button>
          )}
        </section>
      )}
      {lines.length + found.stops.length === 0 && <p className="muted">{t.transitNone}</p>}
      <p className="muted small">{t.transitFooter}</p>
    </>
  );
}

const linesText = (s: TransitStop, net: TransitNetwork) => [...new Set(s.lines.map((l) => net.lines[l]!.no).filter(Boolean))].slice(0, 6).join(", ");

function Sign({ line }: { line: TransitLine }) {
  return line.no ? <span className={`shield shield-${line.mode === "tram" ? "state" : "transit"}`}>{line.no}</span> : null;
}

function LineRows({ op, lines, onChoose }: { op: string; lines: TransitLine[]; onChoose: (ref: string) => void }) {
  return (
    <ul className="rows">
      {lines.map((l) => (
        <li key={l.id}>
          <button onClick={() => onChoose(lineRef(op, l))}>
            <span className="ferry-row">
              <Sign line={l} />
              <span>{l.name}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Head({ title, line, onBack }: { title: string; line?: TransitLine; onBack: () => void }) {
  const { t } = useLang();
  return (
    <div className="panel-head" data-grab>
      <button className="icon-btn" onClick={onBack} aria-label={t.back} title={t.back}>
        <Icon name="back" />
      </button>
      <h2>
        {line && <Sign line={line} />} {title}
      </h2>
    </div>
  );
}

function StopPanel({ op, stop, net, onChoose }: { op: string; stop: TransitStop; net: TransitNetwork; onChoose: (ref: string | null) => void }) {
  const { t } = useLang();
  const [times, setTimes] = useState<TransitTimes | null | undefined>(undefined);
  const [minute, setMinute] = useState(minuteNow);
  useEffect(() => {
    let mine = true;
    void getData<TransitTimes>(`transit/${op}/t${stop.f}.json`).then((x) => mine && setTimes(x));
    const id = setInterval(() => setMinute(minuteNow()), 20_000);
    return () => {
      mine = false;
      clearInterval(id);
    };
  }, [op, stop.f]);
  const next = nextDepartures(net, times ?? null, stop.id, localParts(new Date()).date, minute);
  return (
    <article className="panel">
      <div data-peek>
        <Head title={stop.name} onBack={() => onChoose(op)} />
        {times === undefined && <RowBones n={4} />}
        {times === null && <p className="muted">{t.loadFailed}</p>}
        {times && next.length === 0 && <p className="muted">{t.transitNoneSoon}</p>}
        {next.length > 0 && (
          <ul className="rows departures">
            {next.map((d) => (
              <li key={`${d.line.id}${d.head}`}>
                <button onClick={() => onChoose(lineRef(op, d.line))}>
                  <span className="ferry-row">
                    <Sign line={d.line} />
                    <span>
                      {d.head}
                      {d.next.length > 1 && <span className="muted small row-note">{t.transitThen(d.next.slice(1).map(clock).join(", "))}</span>}
                    </span>
                  </span>
                  <span className="row-value">{d.next[0]! - minute < SOON_MIN ? t.inMinutes(d.next[0]! - minute) : clock(d.next[0]!)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="muted small">{t.transitPlanned}</p>
      <div className="panel-actions">
        <ShareButton title={stop.name} path={`/?r=J&b=${encodeURIComponent(stopRef(op, stop))}`} />
      </div>
    </article>
  );
}

function LinePanel({ op, line, net, onChoose }: { op: string; line: TransitLine; net: TransitNetwork; onChoose: (ref: string | null) => void }) {
  const { t } = useLang();
  // In the order in which the drawn way passes them.
  const stops = useMemo(() => {
    const way = line.line[0] ?? [];
    const along = (s: TransitStop) => way.reduce((best, [x, y], i) => ((d) => (d < best.d ? { d, i } : best))(Math.hypot((x - s.lon) * 0.7, y - s.lat)), { d: Infinity, i: 0 }).i;
    return net.stops.filter((s) => s.lines.includes(line.id)).map((s) => ({ s, i: along(s) })).sort((a, b) => a.i - b.i).map((x) => x.s);
  }, [line, net]);
  return (
    <article className="panel">
      <div data-peek>
        <Head title={line.name} line={line} onBack={() => onChoose(op)} />
      </div>
      <section>
        <h3>{t.transitStops}</h3>
        <ol className="state-line transit-line">
          {stops.map((s) => (
            <li key={s.id}>
              <button onClick={() => onChoose(stopRef(op, s))}>
                <span className="state-dot" aria-hidden />
                <span>{s.name}</span>
              </button>
            </li>
          ))}
        </ol>
      </section>
      <div className="panel-actions">
        <ShareButton title={`${line.no} ${line.name}`.trim()} path={`/?r=J&b=${encodeURIComponent(lineRef(op, line))}`} />
      </div>
    </article>
  );
}
