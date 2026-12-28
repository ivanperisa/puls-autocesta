"use client";

import { useEffect, useMemo, useState } from "react";
import { localParts, type Camera, type FerryFile, type FerryLine, type FerryTimes, type PublicEvent } from "@puls/shared";
import { distanceKm } from "../lib/conditions";
import { load } from "../lib/data";
import { date, num } from "../lib/format";
import { clock } from "../lib/transit";
import { abroad, camerasAt, findLines, island, lineId, lineName, linesAt, OPERATOR_URL } from "../lib/ferries";
import { useLang } from "../lib/i18n";
import { asEvent, asWeather, nearest, type StateData } from "../lib/stateroads";
import { Cameras } from "./Cameras";
import { WeatherTiles } from "./Conditions";
import { Icon } from "./Icons";
import { EventItem } from "./Panel";
import { ShareButton } from "./Share";
import { RowBones } from "./Skeleton";

const NEAR_REPORT_KM = 5;
const NEAR_STATION_KM = 20;

type Props = { file: FerryFile | null | undefined; state: StateData | null | undefined; chosen: string | null; cameras: Camera[]; onCamera: (id: string) => void; onChoose: (id: string | null) => void };

/** Ferry lines and ports. Sailing times only where the operator has published them; otherwise a link to its own timetable. */
export function FerryPanel({ file, state, chosen, cameras, onCamera, onChoose }: Props) {
  const { t } = useLang();
  const [times, setTimes] = useState<FerryTimes | null>(null);
  useEffect(() => void load.ferryTimes().then(setTimes), []);
  const [query, setQuery] = useState("");
  const found = useMemo(() => (file ? findLines(file, query) : []), [file, query]);
  const withCamera = useMemo(() => (file ? Object.entries(file.ports).filter(([, p]) => !p.approx && camerasAt(cameras, p).length > 0).sort((a, b) => a[1].name.localeCompare(b[1].name, "hr")) : []), [file, cameras]);
  if (file === undefined)
    return (
      <>
        <h2>{t.ferriesTitle}</h2>
        <RowBones n={8} />
      </>
    );
  if (file === null) return <p className="muted">{t.loadFailed}</p>;
  const line = file.lines.find((l) => lineId(l.no) === chosen);
  if (line) return <LinePanel key={line.no} line={line} times={times} file={file} state={state} cameras={cameras} onCamera={onCamera} onChoose={onChoose} />;
  if (chosen && file.ports[chosen]) return <PortPanel key={chosen} id={chosen} times={times} file={file} state={state} cameras={cameras} onCamera={onCamera} onChoose={onChoose} />;

  const groups: [string, FerryLine[]][] = [
    [t.ferryCars, found.filter((l) => l.kind === "car" && !abroad(l))],
    [t.ferryPeople, found.filter((l) => l.kind !== "car" && !abroad(l))],
    [t.ferryItaly, found.filter(abroad)],
  ];
  return (
    <>
      <div data-peek className="ferry-find">
        <h2>{t.ferriesTitle}</h2>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.ferrySearch} aria-label={t.ferrySearch} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" />
      </div>
      {!query.trim() && withCamera.length > 0 && (
        <section>
          <h2>{t.ferryCameras}</h2>
          <div className="port-chips">
            {withCamera.map(([id, p]) => (
              <button key={id} onClick={() => onChoose(id)}>
                <Icon name="camera" size={16} /> {p.name}
              </button>
            ))}
          </div>
        </section>
      )}
      {found.length === 0 && <p className="muted">{t.ferryNone}</p>}
      {groups.map(
        ([title, lines]) =>
          lines.length > 0 && (
            <section key={title}>
              <h2>{title}</h2>
              <LineRows lines={lines} file={file} onChoose={onChoose} />
            </section>
          ),
      )}
      <p className="muted small">{t.ferryFooter}</p>
    </>
  );
}

function LineRows({ lines, file, onChoose }: { lines: FerryLine[]; file: FerryFile; onChoose: (id: string) => void }) {
  const { t, lang } = useLang();
  return (
    <ul className="rows">
      {lines.map((l) => {
        const { name, via } = lineName(l, file.ports);
        return (
          <li key={l.no}>
            <button onClick={() => onChoose(lineId(l.no))}>
              <span className="ferry-row">
                <span className="shield shield-ferry">{l.no}</span>
                <span>
                  {name}
                  {via.length > 0 && <span className="muted small row-note">{t.ferryVia(via.join(", "))}</span>}
                </span>
              </span>
              {l.km !== null && <span className="muted small nowrap">{num(l.km, lang)} km</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Head({ title, badge, onBack }: { title: string; badge?: string; onBack: () => void }) {
  const { t } = useLang();
  return (
    <div className="panel-head" data-grab>
      <button className="icon-btn" onClick={onBack} aria-label={t.back} title={t.back}>
        <Icon name="back" />
      </button>
      <h2>
        {badge && <span className="shield shield-ferry">{badge}</span>} {title}
      </h2>
    </div>
  );
}

type OneProps = { times: FerryTimes | null; file: FerryFile; state: StateData | null | undefined; cameras: Camera[]; onCamera: (id: string) => void; onChoose: (id: string | null) => void };

function Notices({ state, at }: { state: StateData | null | undefined; at: { lon: number; lat: number }[] }) {
  const { t } = useLang();
  const events: PublicEvent[] = (state?.now?.reports ?? []).filter((r) => at.some((p) => distanceKm(r, p) <= NEAR_REPORT_KM)).slice(0, 5).map(asEvent);
  if (events.length === 0) return null;
  return (
    <section>
      <h3>{t.ferryNotices}</h3>
      <ul className="event-list">
        {events.map((e) => (
          <EventItem key={e.id} e={e} />
        ))}
      </ul>
    </section>
  );
}

/** Sailings of one day: of a line with all its ports, or from one port on every line. */
function Sailings({ times, file, no, port }: { times: FerryTimes | null; file: FerryFile; no?: string; port?: string }) {
  const { t, lang } = useLang();
  const now = new Date();
  const today = localParts(now).date;
  const minute = localParts(now).hour * 60 + now.getMinutes();
  const ways = (day: string) =>
    Object.entries(times?.days[day] ?? {})
      .filter(([l]) => !no || l === no)
      .flatMap(([l, list]) => list.map((way) => ({ no: l, way: port ? way.slice(Math.max(0, way.findIndex(([p]) => p === port))) : way })))
      .filter(({ way }) => way.length > 1 && (!port || way[0]![0] === port))
      .sort((a, b) => a.way[0]![1] - b.way[0]![1]);
  const days = Object.keys(times?.days ?? {}).filter((d) => d >= today && ways(d).length > 0);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? days[0];
  if (!day) return null;
  const name = (id: string) => file.ports[id]?.name ?? id;
  return (
    <section>
      <h3>{t.sailings}</h3>
      <label className="sail-day">
        <select value={day} onChange={(e) => setPicked(e.target.value)} aria-label={t.sailingDay}>
          {days.map((d) => (
            <option key={d} value={d}>
              {d === today ? t.today : date(d, lang)}
            </option>
          ))}
        </select>
      </label>
      <ul className="sailings">
        {ways(day).map(({ no: l, way }, i) => (
          <li key={i} className={day === today && way[0]![1] < minute ? "gone" : ""}>
            <strong>{clock(way[0]![1])}</strong>
            <span>
              {!port && name(way[0]![0])}
              {port && <span className="shield shield-ferry">{l}</span>}{" "}
              <span className={port ? "" : "muted"}>{way.slice(1).map(([p, m]) => `${name(p)} ${clock(m)}`).join(", ")}</span>
            </span>
          </li>
        ))}
      </ul>
      {times?.validTo && <p className="muted small">{t.sailingsTo(date(times.validTo, lang))}</p>}
    </section>
  );
}

function LinePanel({ line, times, file, state, cameras, onCamera, onChoose }: OneProps & { line: FerryLine }) {
  const { t, lang } = useLang();
  const { name } = lineName(line, file.ports);
  const stops = [...new Set(line.stops)].flatMap((id) => (file.ports[id] ? [{ id, ...file.ports[id] }] : []));
  const seen = stops.filter((s) => !s.approx);
  const pictures = [...new Map(seen.flatMap((s) => camerasAt(cameras, s)).map((c) => [c.id, c])).values()];
  return (
    <article className="panel">
      <div data-peek>
        <Head title={name} badge={line.no} onBack={() => onChoose(null)} />
        <p className="ferry-facts">
          <strong className={line.kind === "car" ? "takes" : ""}>{t.ferryKind[line.kind ?? "unknown"]}</strong>
          <span className="muted">{[line.operator, line.km !== null && t.ferryKm(num(line.km, lang))].filter(Boolean).join(", ")}</span>
        </p>
      </div>
      <Sailings times={times} file={file} no={line.no} />
      <a className="btn primary" href={OPERATOR_URL[line.operator]} target="_blank" rel="noreferrer">
        {t.ferryTimes(line.operator)}
      </a>
      <Cameras cameras={pictures} title={t.ferryCameras} onOpen={onCamera} />
      <section>
        <h3>{t.ferryStops}</h3>
        <ol className="state-line ferry-line">
          {stops.map((s) => (
            <li key={s.id}>
              <button onClick={() => onChoose(s.id)}>
                <span className="state-dot" aria-hidden />
                <span>{s.name}</span>
                {!s.approx && camerasAt(cameras, s).length > 0 && (
                  <span className="muted">
                    <Icon name="camera" size={18} />
                    <span className="sr-only">{t.layerCameras}</span>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ol>
      </section>
      <Notices state={state} at={seen} />
      <div className="panel-actions">
        <ShareButton title={`${line.no} ${name}`} path={`/?r=T&b=${lineId(line.no)}`} />
      </div>
    </article>
  );
}

function PortPanel({ id, times, file, state, cameras, onCamera, onChoose }: OneProps & { id: string }) {
  const { t } = useLang();
  const port = file.ports[id]!;
  const station = nearest(state?.now?.weather ?? [], port, NEAR_STATION_KM)[0];
  return (
    <article className="panel">
      <div data-peek>
        <Head title={[port.name, island(id)].filter(Boolean).join(", ")} onBack={() => onChoose(null)} />
      </div>
      <Cameras cameras={port.approx ? [] : camerasAt(cameras, port)} title={t.ferryPortCameras} onOpen={onCamera} />
      <Sailings times={times} file={file} port={id} />
      <section>
        <h3>{t.ferryFrom}</h3>
        <LineRows lines={linesAt(file, id)} file={file} onChoose={onChoose} />
      </section>
      <Notices state={state} at={[port]} />
      {station && <WeatherTiles station={asWeather(station)} km={distanceKm(station, port)} gust={station.windGustKmh ?? 0} />}
      <div className="panel-actions">
        <ShareButton title={port.name} path={`/?r=T&b=${id}`} />
      </div>
    </article>
  );
}
