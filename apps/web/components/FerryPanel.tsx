"use client";

import { useMemo, useState } from "react";
import type { Camera, FerryFile, FerryLine, PublicEvent } from "@puls/shared";
import { distanceKm } from "../lib/conditions";
import { num } from "../lib/format";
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

/** Ferry lines and ports. Sailing times are left to the operators: they change by season. */
export function FerryPanel({ file, state, chosen, cameras, onCamera, onChoose }: Props) {
  const { t } = useLang();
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
  if (line) return <LinePanel key={line.no} line={line} file={file} state={state} cameras={cameras} onCamera={onCamera} onChoose={onChoose} />;
  if (chosen && file.ports[chosen]) return <PortPanel key={chosen} id={chosen} file={file} state={state} cameras={cameras} onCamera={onCamera} onChoose={onChoose} />;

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

type OneProps = { file: FerryFile; state: StateData | null | undefined; cameras: Camera[]; onCamera: (id: string) => void; onChoose: (id: string | null) => void };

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

function LinePanel({ line, file, state, cameras, onCamera, onChoose }: OneProps & { line: FerryLine }) {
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

function PortPanel({ id, file, state, cameras, onCamera, onChoose }: OneProps & { id: string }) {
  const { t } = useLang();
  const port = file.ports[id]!;
  const station = nearest(state?.now?.weather ?? [], port, NEAR_STATION_KM)[0];
  return (
    <article className="panel">
      <div data-peek>
        <Head title={[port.name, island(id)].filter(Boolean).join(", ")} onBack={() => onChoose(null)} />
      </div>
      <Cameras cameras={port.approx ? [] : camerasAt(cameras, port)} title={t.ferryPortCameras} onOpen={onCamera} />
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
