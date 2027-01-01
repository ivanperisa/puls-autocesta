"use client";

import { Bone, RowBones } from "./Skeleton";
import { useEffect, useMemo, useState } from "react";
import { TOLL_CLASSES, type Camera, type NowFile, type PublicEvent, type RestArea, type TollFile } from "@puls/shared";
import { icy, type Signs, type Weather } from "../lib/conditions";
import { camerasOn, getData, type Segment, type TruckPark } from "../lib/data";
import { date, duration, eur, minutes, num, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { routeTime, tripToll, type Place, type Travel } from "../lib/route";
import type { OldTrip } from "../lib/oldroad";
import { sameTrip, toggleTrip, useTrips } from "../lib/trips";
import { Cameras } from "./Cameras";
import { LimitSign } from "./Conditions";
import { TripCost } from "./TripCost";
import { eventKind } from "../lib/events";
import { setAlert, useAlert } from "../lib/alerts";
import { AlertButton } from "./AlertButton";
import { usePrefs } from "../lib/prefs";
import { Departure } from "./Departure";
import { Icon } from "./Icons";
import { OldRoad } from "./OldRoad";
import { ShareButton } from "./Share";
import { facilityList, PeekEvent, stationName, titleCase, TruckList } from "./Panel";

/** Below this the delay is noise in HAC's estimate. */
export const DELAY_MIN_S = 120;
const ORDER = ["closure", "accident", "roadworks"];

type Props = {
  from: Place;
  to: Place;
  legs: Segment[] | null;
  now: NowFile | null;
  travel: Map<string, Travel>;
  weather: Weather[];
  signs: Signs | null;
  restAreas: RestArea[];
  cameras: Camera[];
  onCamera: (id: string) => void;
  trucks: TruckPark[];
  oldRoad: OldTrip | null | undefined;
  colour: (id: string) => string;
  label: (id: string) => string;
  onSelect: (id: string) => void;
};

export function RoutePanel({ from, to, legs, now, travel, weather, signs, restAreas, cameras, onCamera, trucks, oldRoad, colour, label, onSelect }: Props) {
  const { t, lang } = useLang();
  const [tolls, setTolls] = useState<TollFile | null>(null);
  useEffect(() => void getData<TollFile>("tolls.json").then(setTolls), []);

  const prefs = usePrefs();
  const trip = { od: from.name, do: to.name };
  const alert = useAlert(trip);
  const kept = useTrips().some((x) => sameTrip(x, trip));

  const order = useMemo(() => new Map((legs ?? []).map((s, i) => [s.id, i])), [legs]);
  const events = useMemo(() => {
    const first = (e: PublicEvent) => Math.min(...e.segmentIds.flatMap((id) => order.get(id) ?? []));
    return (now?.events ?? [])
      .filter((e) => e.endedAtUtc === null && ORDER.includes(e.type) && e.segmentIds.some((id) => order.has(id)))
      .sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || first(a) - first(b));
  }, [now, order]);

  if (!legs?.length)
    return (
      <div data-peek>
        <p className="route-none">{t.routeNone}</p>
      </div>
    );

  const { totalS, delayS, km, assumed } = routeTime(legs, travel, now?.segments ?? {});
  const start = titleCase(legs[0]!.properties.fromJunction);
  const end = titleCase(legs.at(-1)!.properties.toJunction);
  const toll = tolls ? tripToll(legs, tolls, TOLL_CLASSES.indexOf(prefs.cls)) : null;

  const here = weather.filter((w) => w.nearestSegmentId && order.has(w.nearestSegmentId));
  const extreme = (value: (w: Weather) => number | null, sign: 1 | -1) =>
    here.filter((w) => value(w) !== null).sort((a, b) => sign * (value(a)! - value(b)!))[0];
  const cold = extreme((w) => w.roadSurfaceTemperatureC, 1);
  const gust = extreme((w) => w.windGustKmh, -1);
  const fog = extreme((w) => (w.visibilityM !== null && w.visibilityM < 1000 ? w.visibilityM : null), 1);
  const surface = here.filter((w) => w.roadCondition === "dry" || w.roadCondition === "wet");
  const conditions = [
    [t.coldestRoad, cold, cold && `${num(cold.roadSurfaceTemperatureC, lang, 1)} °C`],
    [t.strongestGust, gust, gust && `${num(gust.windGustKmh, lang)} km/h`],
    [t.worstVisibility, fog, fog && `${num(fog.visibilityM, lang)} m`],
  ] as const;

  const rest = restAreas.filter((a) => a.nearestSegmentId && order.has(a.nearestSegmentId)).sort((a, b) => order.get(a.nearestSegmentId!)! - order.get(b.nearestSegmentId!)!);
  const chargers = rest.filter((a) => a.facilities.includes("electricChargingStation"));
  const listed = chargers.map((a) => a.updatedAtUtc).filter((d): d is string => !!d).sort()[0];

  const along = camerasOn(cameras, legs);
  return (
    <div className="panel">
      <div data-peek>
        <div className="figures route-figures">
          <div className="figure">
            <div className="figure-value">{now || travel.size ? duration(totalS, lang) : <Bone w="8rem" />}</div>
            <div className={delayS >= DELAY_MIN_S ? "small warn-text" : "muted small"}>{delayS >= DELAY_MIN_S ? t.routeDelay(minutes(delayS, lang)) : t.routeNoDelay}</div>
          </div>
          <div className="figure">
            <div className="figure-value">
              {num(km, lang)} <span className="unit">km</span>
            </div>
            <div className="muted small">{t.routeArrive(time(new Date(Date.now() + totalS * 1000).toISOString(), lang))}</div>
          </div>
          <div className="figure">
            <div className="figure-value">
              {toll ? (
                <>
                  {toll.state === "least" && <span className="unit">{t.tollLeast} </span>}
                  {toll.state === "unknown" ? "–" : eur(toll.eur, lang)}
                </>
              ) : (
                <Bone w="5rem" />
              )}
            </div>
            <div className="muted small">{toll?.state === "free" ? t.tollNone : toll?.state === "unknown" ? t.tollUnknown : t.tollFor(prefs.cls)}</div>
          </div>
        </div>
        <PeekEvent events={events} />
      </div>
      <div className="actions">
        <button className="btn with-icon" aria-pressed={kept} onClick={() => (toggleTrip(trip), kept && alert && void setAlert(trip, null, lang))}>
          <Icon name="star" size={20} />
          {kept ? t.tripSaved : t.tripSave}
        </button>
        <ShareButton title={`${from.name} – ${to.name}`} path={`/?od=${encodeURIComponent(from.name)}&do=${encodeURIComponent(to.name)}`} />
      </div>
      <AlertButton key={`${from.name}|${to.name}`} trip={trip} legs={legs} onOn={() => !kept && toggleTrip(trip)} />
      <p className="muted small">
        {t.routeScope(start, end)}
        {(from.off || to.off) && ` ${t.routeOff}`}
        {assumed > 0 && ` ${t.routeAssumed(assumed)}`}
      </p>

      <section>
        <h3>{t.onRoute}</h3>
        {events.length === 0 ? (
          now ? <p className="muted">{t.onRoadNone}</p> : <RowBones n={3} />
        ) : (
          <ul className="rows">
            {events.map((e) => (
              <li key={e.id}>
                <button onClick={() => onSelect(e.segmentIds.find((id) => order.has(id))!)}>
                  <span className="event-row">
                    <strong className={`type-${eventKind(e)}`}>
                      {e.road} {t.eventType[eventKind(e)]}
                    </strong>
                    <span className="clamp">{(lang === "en" ? e.description.en : e.description.hr) ?? e.description.hr ?? ""}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {tolls && <TripCost legs={legs} km={km} file={tolls} />}

      <Departure legs={legs} />

      {tolls && <OldRoad old={oldRoad} km={km} s={totalS} toll={toll!.eur} roads={[...new Set(legs.map((s) => s.properties.road))]} />}

      {along.length > 0 && (
        <details className="more">
          <summary>
            {t.camerasRoute} <span className="muted count">{along.length}</span>
          </summary>
          <Cameras bare cameras={along} title={t.camerasRoute} onOpen={onCamera} />
        </details>
      )}

      {here.length > 0 && (
        <details className="more">
          <summary>
            {t.routeWeather}
            {cold && <span className="muted count">{num(cold.roadSurfaceTemperatureC, lang, 1)} °C</span>}
          </summary>
          {here.some(icy) && <p className="small warn">{t.icyHint}</p>}
          <ul className="rows">
            {surface.length > 0 && (
              <li className="row-plain">
                <span>{t.wetStations}</span>
                <span className="row-value">{t.ofStations(surface.filter((w) => w.roadCondition === "wet").length, surface.length)}</span>
              </li>
            )}
            {conditions.map(
              ([name, w, value]) =>
                w && (
                  <li key={name}>
                    <button onClick={() => onSelect(w.nearestSegmentId!)}>
                      <span>
                        {name}
                        <span className="muted small row-note">{stationName(w)}</span>
                      </span>
                      <span className="row-value">{value}</span>
                    </button>
                  </li>
                ),
            )}
          </ul>
        </details>
      )}

      <details className="more strip one-way">
        <summary>
          {t.routeSegments} <span className="muted count">{legs.length}</span>
        </summary>
        <ol>
          {legs.map((s, i) => {
            const p = s.properties;
            const limit = signs?.bySegment.get(s.id)?.limits[0];
            return (
              <li key={s.id}>
                <div className="junction">
                  {titleCase(p.fromJunction)} {p.road !== legs[i - 1]?.properties.road && <span className="shield">{p.road}</span>}
                </div>
                <div className="stretch">
                  <span className="lane" style={{ background: colour(s.id) }} />
                  <button className="cell" onClick={() => onSelect(s.id)} aria-label={`${titleCase(p.fromJunction)} – ${titleCase(p.toJunction)}: ${label(s.id) || t.noData}`}>
                    {label(s.id) || "–"}
                    {limit !== undefined && limit <= 80 && <LimitSign kmh={limit} size={22} />}
                    <span className="muted small leg-km">{num(p.lengthKm, lang)} km</span>
                  </button>
                </div>
                {i === legs.length - 1 && <div className="junction">{end}</div>}
              </li>
            );
          })}
        </ol>
      </details>

      {rest.length > 0 && (
        <details className="more">
          <summary>
            {t.restAreas} <span className="muted count">{rest.length}</span>
          </summary>
          <p className="muted small">
            {t.restCount(rest.length, chargers.length)} {listed && t.restSource(date(listed.slice(0, 10), lang))}
          </p>
          <ul className="rest-list">
            {rest.map((a) => (
              <li key={a.id}>
                <strong>{a.name}</strong>
                {chargers.includes(a) && (
                  <span className="charger">
                    <Icon name="bolt" size={16} />
                    {t.facility.electricChargingStation}
                  </span>
                )}
                <div className="muted small">{facilityList(a, t.facility)}</div>
              </li>
            ))}
          </ul>
        </details>
      )}
      <TruckList trucks={trucks.filter((p) => order.has(p.segmentId)).sort((a, b) => order.get(a.segmentId)! - order.get(b.segmentId)!)} />
    </div>
  );
}
