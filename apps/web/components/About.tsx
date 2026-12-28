"use client";

import { useEffect, useState } from "react";
import { RULES, type NowFile, type SourceId, type Status } from "@puls/shared";
import { load } from "../lib/data";
import { ago, date } from "../lib/format";
import { useLang } from "../lib/i18n";
import { Board, Odometer } from "./Board";

export function About() {
  const { t, lang } = useLang();
  const [now, setNow] = useState<NowFile | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => setInstalled(matchMedia("(display-mode: standalone)").matches), []);
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    load.now().then(setNow);
    load.status().then(setStatus);
  }, []);
  const start = now?.firstDataUtc ? date(now.firstDataUtc.slice(0, 10), lang) : "–";
  return (
    <main className="screen">
      <div className="col">
        <Board title={t.aboutTitle}>
          <p className="board-sub">{t.collectedSince}</p>
          <Odometer text={start} />
          <p className="board-sub">{t.collectedEvery}</p>
        </Board>
        <section>
        </section>
        {!installed && (
          <section>
            <h3>{t.install}</h3>
            <p className="small">{t.installHow}</p>
          </section>
        )}
        {status && (
          <section className="wide-only">
            <h3>{t.sourcesNow}</h3>
            <ul className="rows">
              {(Object.keys(t.sourceName) as SourceId[]).map((id) => (
                <li key={id} className="row-plain">
                  <span>{t.sourceName[id]}</span>
                  <span className="muted small">{ago(status.sources[id]?.lastSnapshotUtc, lang)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <div className="stage prose">
      {lang === "en" ? (
        <>
          <p>
            Motorway Pulse shows traffic on Croatian motorways: HAC (Hrvatske autoceste), AZM (the A2) and Bina-Istra (the A8 and A9). It has no server or database: data is fetched every 5 minutes, statistics are computed every hour and
            served as files. Collection started on <strong>{start}</strong>.
          </p>
          <h2>Sources</h2>
          <ul>
            <li>HAC traffic counters, events and roadworks, travel times, signs above the road, weather stations and rest areas, from the Croatian National Access Point (promet-info.hr), DATEX II.</li>
            <li>AZM counters, signs, weather stations and events for the A2; HAK (Croatian Auto Club) events and roadworks.</li>
            <li>State roads: counters, events, roadworks and weather stations of Hrvatske ceste, HAK notices for county and local roads, and HAK cameras at borders, ferry ports, bridges and mountain roads.</li>
            <li>Ferries: lines and ports from the public transport data of the national access point (Jadrolinija), with the line Stinica – Mišnjak of Rapska plovidba added by hand; routes at sea from OpenStreetMap. Sailing times show while the timetable Jadrolinija published there is valid; there is no data on disruptions.</li>
            <li>Public transport: timetables (GTFS) of ZET, Autotrolej, GPP Osijek, Pulapromet, Autotransport Karlovac and HŽ Putnički prijevoz from the national access point, once a day. Only operators with a valid timetable are shown. Operators that publish no routes (Osijek, Karlovac) are drawn along OpenStreetMap streets, so a route may differ in places. Public garages and bicycle places are data of the City of Zagreb.</li>
            <li>Cameras: HAC, Bina-Istra and HAK. The pictures come straight from their servers; cameras whose picture is older than an hour are left out (checked every 3 hours).</li>
            <li>Truck parking: HAC list from 2017.</li>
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
              <strong>State roads:</strong> both directions of a counter are added up and their speeds weighted by flow. The speed on a clear road is the 85th percentile of hourly speeds over the last 14 days. The colour is
              the present speed as a share of it; with few vehicles the mean of the last hour decides, and below 24 vehicles per hour there is no colour.
            </li>
            <li>
              <strong>Event impact</strong> describes how traffic differed while an event lasted; it does not prove the event caused it.
            </li>
          </ul>
          <h2>Privacy</h2>
          <ul>
            <li>There are no accounts or cookies. Kept trips, your vehicle and the settings stay on your device. Cloudflare counts visits without cookies.</li>
            <li>If you turn on alerts, we store the notification address your browser gives and the trip you want them for. Both are deleted as soon as you turn them off.</li>
          </ul>
          <h2>Limits</h2>
          <ul>
            <li>Signs show what HAC reports for the electronic signs. Lane closures older than 3 days and warnings older than 60 days are left out, because many were never cleared. The signs on the road always apply.</li>
            <li>Wind: HAC does not state the unit clearly; the values match metres per second and are converted to km/h.</li>
            <li>Rest area facilities and chargers come from a HAC list mostly last edited in 2023; whether a charger is free or working is not known.</li>
            <li>The A8 and A9 have no public counters, so there are no speeds or vehicle numbers. Bina-Istra&apos;s signs have not changed in the feed since May 2025 and are not shown. Some new stretches (A1 south of Ploče) have no segment yet.</li>
            <li>The A2 counts one minute at a time: its speed is live, vehicles per hour are from the last full hour.</li>
            <li>The old road comparison uses speed limits from OpenStreetMap, so it leaves out traffic lights and queues. Not every state road is included.</li>
            <li>A state road counter measures one point, so a queue between two counters does not show. A counter by a crossing or in a town also slows down because of traffic lights.</li>
            <li>HAK repeats most HAC events; its version is shown only where the operator has none.</li>
            <li>Counter coordinates and some junction positions in the feed are imprecise; segments follow HAC&apos;s junctions and kilometre posts.</li>
            <li>Statistics need weeks of data; until then the pages say how much is missing.</li>
          </ul>
        </>
      ) : (
        <>
          <p>
            Puls prometa prikazuje promet u Hrvatskoj: autoceste (HAC, AZM na A2, Bina-Istra na A8 i A9), državne ceste, trajekte i javni prijevoz. Nema poslužitelja ni baze: podaci se dohvaćaju svakih 5 minuta, statistika se računa svaki sat i
            poslužuje kao datoteke. Prikupljanje traje od <strong>{start}</strong>
          </p>
          <h2>Izvori</h2>
          <ul>
            <li>HAC brojila prometa, događaji i radovi, vrijeme putovanja, znakovi iznad ceste, meteo postaje i odmorišta, preko Nacionalne pristupne točke RH (promet-info.hr), DATEX II.</li>
            <li>AZM-ova brojila, znakovi, meteo postaje i događaji za A2; HAK-ovi događaji i radovi.</li>
            <li>Državne ceste: brojila, događaji, radovi i meteo postaje Hrvatskih cesta, HAK-ove obavijesti za županijske i lokalne ceste te HAK-ove kamere na granicama, u trajektnim lukama, na mostovima i planinskim cestama.</li>
            <li>Trajekti: linije i luke iz podataka nacionalne pristupne točke o javnom prijevozu (Jadrolinija), uz ručno dodanu liniju Stinica – Mišnjak Rapske plovidbe; plovni putovi iz OpenStreetMapa. Polasci se prikazuju dok vrijedi red plovidbe koji je Jadrolinija objavila na toj točki; prekida plovidbe nema.</li>
            <li>Javni prijevoz: vozni redovi (GTFS) ZET-a, Autotroleja, GPP-a Osijek, Pulaprometa, Autotransporta Karlovac i HŽ Putničkog prijevoza s nacionalne pristupne točke, jednom dnevno. Prikazani su samo prijevoznici s važećim voznim redom. Prijevoznici koji ne objavljuju trase (Osijek, Karlovac) ucrtani su po ulicama iz OpenStreetMapa, pa trasa ponegdje može odstupati. Javne garaže i biciklistička mjesta su podaci Grada Zagreba.</li>
            <li>Kamere: HAC, Bina-Istra i HAK. Slike dolaze izravno s njihovih poslužitelja; kamere čija je slika starija od sat vremena ne prikazuju se (provjera svaka 3 sata).</li>
            <li>Parkirališta za kamione: HAC-ov popis iz 2017.</li>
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
              <strong>Državne ceste:</strong> oba smjera brojila se zbrajaju, a brzine ponderiraju protokom. Brzina na slobodnoj cesti je 85. percentil satnih brzina u zadnjih 14 dana. Boja pokazuje
              koliki je njezin dio sadašnja brzina; kad je vozila malo, odlučuje prosjek zadnjeg sata, a ispod 24 vozila na sat boje nema.
            </li>
            <li>
              <strong>Učinak događaja</strong> opisuje koliko je promet odstupao dok je događaj trajao, ali ne dokazuje uzrok.
            </li>
          </ul>
          <h2>Privatnost</h2>
          <ul>
            <li>Nema prijave ni kolačića. Spremljeni putovi, vozilo i postavke ostaju na tvojem uređaju. Cloudflare broji posjete bez kolačića.</li>
            <li>Ako uključiš obavijesti, spremamo adresu za obavijesti koju daje preglednik i put za koji ih želiš. Brišu se čim ih isključiš.</li>
          </ul>
          <h2>Ograničenja</h2>
          <ul>
            <li>Znakovi su ono što HAC javlja za elektroničke znakove. Zatvoreni trakovi stariji od 3 dana i upozorenja starija od 60 dana ne prikazuju se jer mnogi nikad nisu poništeni. Uvijek vrijedi znak na cesti.</li>
            <li>Vjetar: HAC ne navodi jasno jedinicu; vrijednosti odgovaraju metrima u sekundi i preračunate su u km/h.</li>
            <li>Sadržaji odmorišta i punjači su s HAC-ova popisa koji je uglavnom zadnji put uređen 2023.; ne zna se je li punjač slobodan ni radi li.</li>
            <li>A8 i A9 nemaju javna brojila, pa za njih nema brzina ni broja vozila. Znakovi Bina-Istre u izvoru se ne mijenjaju od svibnja 2025., pa se ne prikazuju. Neke nove dionice (A1 južno od Ploča) još nisu u podacima.</li>
            <li>A2 broji vozila minutu po minutu: brzina je uživo, a vozila na sat su iz zadnjeg punog sata.</li>
            <li>Usporedba sa starom cestom računa po ograničenjima brzine iz OpenStreetMapa, bez semafora i zastoja. Nisu uključene sve državne ceste.</li>
            <li>Brojilo na državnoj cesti mjeri jednu točku, pa se kolona između dva brojila ne vidi. Uz raskrižje ili u gradu brzinu smanjuju i semafori.</li>
            <li>HAK ponavlja većinu HAC-ovih događaja; njegova se verzija prikazuje samo gdje je upravitelj nema.</li>
            <li>Koordinate brojila i neki čvorovi u izvoru su netočni; dionice slijede HAC-ove čvorove i stacionaže.</li>
            <li>Statistika traži tjedne podataka; do tada stranice pišu koliko još nedostaje.</li>
          </ul>
        </>
      )}
      <p className="muted small">{t.footer}</p>
      </div>
    </main>
  );
}
