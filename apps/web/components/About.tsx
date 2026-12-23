"use client";

import { useEffect, useState } from "react";
import { RULES, type NowFile } from "@puls/shared";
import { load } from "../lib/data";
import { date } from "../lib/format";
import { useLang } from "../lib/i18n";

export function About() {
  const { t, lang } = useLang();
  const [now, setNow] = useState<NowFile | null>(null);
  useEffect(() => {
    load.now().then(setNow);
  }, []);
  const start = now?.firstDataUtc ? date(now.firstDataUtc.slice(0, 10), lang) : "–";
  return (
    <main className="page prose">
      <h1>{t.aboutTitle}</h1>
      {lang === "en" ? (
        <>
          <p>
            Motorway Pulse shows traffic on the motorways run by HAC (Hrvatske autoceste). It has no server or database: data is fetched every 5 minutes, statistics are computed every hour and
            served as files. Collection started on <strong>{start}</strong>.
          </p>
          <h2>Sources</h2>
          <ul>
            <li>HAC traffic counters, events and roadworks, travel times, signs above the road, weather stations and rest areas, from the Croatian National Access Point (promet-info.hr), DATEX II.</li>
            <li>Toll prices: HAC price list API (data.gov.hr), checked daily.</li>
            <li>Road geometry: © OpenStreetMap contributors (ODbL). Base map: OpenFreeMap.</li>
          </ul>
          <h2>How the numbers are computed</h2>
          <ul>
            <li>
              <strong>Vehicles per hour:</strong> HAC sends a rolling one-hour flow per lane; the hour takes the last reading of its final 10 minutes. Lanes of one measuring point are added up (if a lane
              is silent the point has no value); a segment takes the median of its measuring points. At least {RULES.minSamplesPerHour} of {RULES.expectedSamplesPerHour} readings per hour are needed.
            </li>
            <li>
              <strong>Speed:</strong> mean of the minute speeds weighted by flow. HAC sends 1 km/h when a counter does not measure speed; an estimate from HAC travel times is shown instead. When two measuring points on a segment contradict each other, neither is shown.
            </li>
            <li>
              <strong>Usual:</strong> median for the same weekday and hour over the last {RULES.typicalWindowWeeks} weeks, Croatian public holidays excluded; needs {RULES.minDaysForTypical} such days
              (range: 25th–75th percentile, {RULES.minDaysForRange} days).
            </li>
            <li>
              <strong>Delay:</strong> current travel time minus free flow (15th percentile of travel times, after {RULES.minDaysForFreeFlow} days).
            </li>
            <li>
              <strong>Forecast:</strong> the usual value for each hour of the next 7 days; holidays use Sunday. Its error is measured every day and shown under Statistics.
            </li>
            <li>
              <strong>Toll revenue:</strong> vehicles counted on a stretch times its part of the HAC price list, without 25 % VAT. Counters only separate long vehicles, so those are priced as the mean
              of classes III and IV and all others as class I. Discounts are not known and not deducted. A stretch without a full day of counts takes its traffic from its neighbours; longer
              gaps are left out and named.
            </li>
            <li>
              <strong>Event impact</strong> describes how traffic differed while an event lasted; it does not prove the event caused it.
            </li>
          </ul>
          <h2>Limits</h2>
          <ul>
            <li>Signs show what HAC reports for the electronic signs. Lane closures older than 3 days and warnings older than 60 days are left out, because many were never cleared. The signs on the road always apply.</li>
            <li>Wind: HAC does not state the unit clearly; the values match metres per second and are converted to km/h.</li>
            <li>Rest area facilities and chargers come from a HAC list mostly last edited in 2023; whether a charger is free or working is not known.</li>
            <li>Only HAC motorways. The A2, A8 and A9 have other operators; some new stretches (A1 south of Ploče) have no segment yet.</li>
            <li>Counter coordinates and some junction positions in the feed are imprecise; segments follow HAC&apos;s junctions and kilometre posts.</li>
            <li>Statistics need weeks of data; until then the pages say how much is missing.</li>
          </ul>
        </>
      ) : (
        <>
          <p>
            Puls autocesta prikazuje promet na autocestama kojima upravljaju Hrvatske autoceste (HAC). Nema poslužitelja ni baze: podaci se dohvaćaju svakih 5 minuta, statistika se računa svaki sat i
            poslužuje kao datoteke. Prikupljanje traje od <strong>{start}</strong>
          </p>
          <h2>Izvori</h2>
          <ul>
            <li>HAC brojila prometa, događaji i radovi, vrijeme putovanja, znakovi iznad ceste, meteo postaje i odmorišta, preko Nacionalne pristupne točke RH (promet-info.hr), DATEX II.</li>
            <li>Cijene cestarine: HAC-ov API cjenika (data.gov.hr), provjera jednom dnevno.</li>
            <li>Geometrija cesta: © OpenStreetMap contributors (ODbL). Podloga: OpenFreeMap.</li>
          </ul>
          <h2>Kako se računa</h2>
          <ul>
            <li>
              <strong>Vozila na sat:</strong> HAC šalje klizni satni protok po traku; sat uzima zadnje očitanje iz svojih zadnjih 10 minuta. Trakovi mjernog mjesta se zbrajaju (ako neki trak ne
              šalje, mjesto nema vrijednost), a dionica uzima medijan mjernih mjesta. Treba barem {RULES.minSamplesPerHour} od {RULES.expectedSamplesPerHour} očitanja u satu.
            </li>
            <li>
              <strong>Brzina:</strong> prosjek minutnih brzina ponderiran protokom. HAC šalje 1 km/h kad brojilo ne mjeri brzinu; tada se prikazuje procjena iz HAC-ova vremena putovanja. Kad si dva mjerna mjesta na dionici proturječe, ne prikazuje se nijedno.
            </li>
            <li>
              <strong>Uobičajeno:</strong> medijan za isti dan u tjednu i sat u zadnjih {RULES.typicalWindowWeeks} tjedana, bez hrvatskih praznika; treba {RULES.minDaysForTypical} takva dana (raspon:
              25. do 75. percentil, {RULES.minDaysForRange} dana).
            </li>
            <li>
              <strong>Kašnjenje:</strong> trenutno vrijeme putovanja minus slobodna vožnja (15. percentil vremena putovanja, nakon {RULES.minDaysForFreeFlow} dana).
            </li>
            <li>
              <strong>Prognoza:</strong> uobičajena vrijednost za svaki sat idućih 7 dana; praznik se računa kao nedjelja. Pogreška se mjeri svaki dan i prikazuje u Statistici.
            </li>
            <li>
              <strong>Zarada od cestarine:</strong> broj vozila na dionici puta njezin dio cijene iz HAC-ova cjenika, bez 25 % PDV-a. Brojila razlikuju samo duga vozila, pa se ona računaju po
              prosjeku skupina III i IV, a sva ostala po skupini I. Popusti nisu poznati i nisu oduzeti. Dionica bez cijelog dana podataka uzima promet susjednih; dulje praznine
              ne ulaze u iznos i navedene su.
            </li>
            <li>
              <strong>Učinak događaja</strong> opisuje koliko je promet odstupao dok je događaj trajao, ali ne dokazuje uzrok.
            </li>
          </ul>
          <h2>Ograničenja</h2>
          <ul>
            <li>Znakovi su ono što HAC javlja za elektroničke znakove. Zatvoreni trakovi stariji od 3 dana i upozorenja starija od 60 dana ne prikazuju se jer mnogi nikad nisu poništeni. Uvijek vrijedi znak na cesti.</li>
            <li>Vjetar: HAC ne navodi jasno jedinicu; vrijednosti odgovaraju metrima u sekundi i preračunate su u km/h.</li>
            <li>Sadržaji odmorišta i punjači su s HAC-ova popisa koji je uglavnom zadnji put uređen 2023.; ne zna se je li punjač slobodan ni radi li.</li>
            <li>Samo HAC-ove autoceste. A2, A8 i A9 imaju druge upravitelje; neke nove dionice (A1 južno od Ploča) još nemaju dionicu.</li>
            <li>Koordinate brojila i neki čvorovi u izvoru su netočni; dionice slijede HAC-ove čvorove i stacionaže.</li>
            <li>Statistika traži tjedne podataka; do tada stranice pišu koliko još nedostaje.</li>
          </ul>
        </>
      )}
      <p className="muted small">{t.footer}</p>
    </main>
  );
}
