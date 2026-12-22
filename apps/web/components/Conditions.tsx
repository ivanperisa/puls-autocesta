"use client";

import type { ReactNode } from "react";
import { icy, type SegmentSigns, type Weather } from "../lib/conditions";
import { num, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { Icon } from "./Icons";
import { stationName } from "./Panel";

/** Stations measure up to 1 or 2 km, so a full reading only means "more than 1 km". */
const LOW_VISIBILITY_M = 500;
const STRONG_GUST_KMH = 60;

export function LimitSign({ kmh, size = 44 }: { kmh: number; size?: number }) {
  const { t } = useLang();
  return (
    <svg className="limit" width={size} height={size} viewBox="0 0 44 44" role="img" aria-label={t.limitShown(kmh)}>
      <circle cx="22" cy="22" r="18.5" fill="#fff" stroke="#c8201a" strokeWidth="6" />
      <text x="22" y="22" dy="0.36em" textAnchor="middle" fontSize={kmh >= 100 ? 14.5 : 18} fontWeight="600" fill="#1b2420">
        {kmh}
      </text>
    </svg>
  );
}

/** A value on a ruler from zero. */
export function Meter({ value, max, colour }: { value: number | null; max: number; colour: string }) {
  return (
    <div className="meter" aria-hidden>
      <div className="meter-fill" style={{ background: colour, transform: `scaleX(${value === null ? 0 : Math.min(1, value / max)})` }} />
    </div>
  );
}

export function SignSummary({ signs }: { signs: SegmentSigns }) {
  const { t } = useLang();
  return (
    <section>
      <h3>{t.signs}</h3>
      <ul className="signs">
        {signs.limits.length > 0 && (
          <li>
            <span className="sign-row">
              {signs.limits.map((l) => (
                <LimitSign key={l} kmh={l} size={36} />
              ))}
            </span>
            {signs.limits.length > 1 && <span className="muted small">{t.limitsVary}</span>}
          </li>
        )}
        {signs.kinds.map((k) => (
          <li key={k}>
            <Icon name="warning" size={20} />
            {t.signKind[k]}
          </li>
        ))}
        {signs.messages.map((m) => (
          <li key={m}>
            <q lang="hr">{m}</q>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Tile({ icon, value, label, alert }: { icon: ReactNode; value: ReactNode; label: string; alert?: boolean }) {
  return (
    <div className={alert ? "tile alert" : "tile"}>
      <dt>{label}</dt>
      <dd>
        {icon}
        <span>{value}</span>
      </dd>
    </div>
  );
}

export function WeatherTiles({ station: w, km, gust }: { station: Weather; km: number; gust: number }) {
  const { t, lang } = useLang();
  const vis = w.visibilityM;
  return (
    <section>
      <h3>{t.weather}</h3>
      {icy(w) && <p className="small warn">{t.icyHint}</p>}
      {gust >= STRONG_GUST_KMH && <p className="small warn">{t.windWarning}</p>}
      <dl className="tiles">
        {w.airTemperatureC !== null && <Tile label={t.temp} icon={<Icon name="thermometer" />} value={<>{num(w.airTemperatureC, lang, 1)} <small>°C</small></>} />}
        {w.roadSurfaceTemperatureC !== null && <Tile label={t.roadTemp} icon={<Icon name="road" />} alert={w.roadSurfaceTemperatureC <= 1} value={<>{num(w.roadSurfaceTemperatureC, lang, 1)} <small>°C</small></>} />}
        {w.roadCondition !== null && w.roadCondition !== "other" && <Tile label={t.surface} icon={<Icon name={w.roadCondition === "wet" ? "drop" : "sun"} />} value={t.surfaceIs[w.roadCondition]} />}
        {w.windGustKmh !== null && (
          <Tile
            label={t.gust}
            alert={gust >= STRONG_GUST_KMH}
            icon={
              w.windDirectionDeg !== null && w.windGustKmh > 0 ? (
                <span className="wind" style={{ transform: `rotate(${w.windDirectionDeg + 180}deg)` }}>
                  <Icon name="arrowUp" />
                </span>
              ) : (
                <Icon name="wind" />
              )
            }
            value={<>{num(gust, lang)} <small>km/h</small></>}
          />
        )}
        {w.precipitation !== null && (
          <Tile
            label={t.precipitation}
            icon={<Icon name={w.precipitation === "none" ? "cloud" : "rain"} />}
            value={<>{t.precipitationIs[w.precipitation]}{w.precipitation !== "none" && !!w.precipitationMmH && <> <small>{num(w.precipitationMmH, lang, 1)} mm/h</small></>}</>}
          />
        )}
        {vis !== null && (
          <Tile label={t.visibility} icon={<Icon name="eye" />} alert={vis < LOW_VISIBILITY_M} value={vis >= 1000 ? <>&gt; 1 <small>km</small></> : <>{num(vis, lang)} <small>m</small></>} />
        )}
        {!!w.snowDepthM && <Tile label={t.snow} icon={<Icon name="cloud" />} alert value={<>{num(w.snowDepthM * 100, lang)} <small>cm</small></>} />}
      </dl>
      <p className="muted small">
        {t.station(stationName(w), km >= 1 ? num(km, lang) : null)} {time(w.measuredAtUtc, lang)}.
      </p>
    </section>
  );
}
