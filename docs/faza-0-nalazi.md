# Faza 0: nalazi

Provjereno 21. 12. 2026. na `https://b2b.promet-info.hr/dc/`, uz odobrene dozvole. Umanjeni primjeri su u `fixtures/hac/`.

## Skupovi podataka

| Skup | Naziv | DATEX II | Veličina (raspakirano / gzip) | Osvježavanje |
| --- | --- | --- | --- | --- |
| Brojila | `b2b.hac.trafficData` | `MeasuredDataPublication` | 2,75 MB / 56 kB | svake minute |
| Događaji | `b2b.hac.situationData` | `SituationPublication` | 452 kB / 30 kB | svake minute |
| Vrijeme putovanja | `b2b.hac.travelTimeData` | `ElaboratedDataPublication` | 161 kB / 5 kB | svake minute |
| Lokacije (dionice, odmorišta) | `b2b.hac.predefinedLocationData` | `PredefinedLocationsPublication` | 401 kB / 17 kB | statično |
| Odmorišta | `b2b.hac.parkingData` | `GenericPublication` / `parkingTablePublication` | 769 kB / 22 kB | statično |
| Lokacije brojila i meteo postaja | `b2b.hac.measurementSiteTableData` | `MeasurementSiteTablePublication` | 4,1 MB / 93 kB | statično |
| Meteo postaje | `b2b.hac.weatherStationsData` | `MeasuredDataPublication` | 559 kB / 13 kB | svake minute |
| Popunjenost odmorišta | `b2b.hac.parkingStatusData` | `GenericPublication` / `parkingStatusPublication` | 2 kB | mrtav skup: 2 odmorišta, zadnje 2024. i 9/2026. |
| VMS znakovi, stanje | `b2b.hac.vmsData` | `VmsPublication` | 97 kB gzip | svake minute; `live/signs.xml` svakih 5 min, bez sirove povijesti |
| VMS znakovi, lokacije | `b2b.hac.vmsTablePublicationData` | `VmsTablePublication` | 120 kB gzip | statično; jednom dnevno, `signs.json` |
| Kamere | ? | – | – | – |

Nazivi su pogođeni prema obrascu `b2b.hac.<nešto>Data`; portal ih ne prikazuje uz popis odobrenih skupova.

- Prijava je HTTP Basic. Bez dozvole za skup server vraća `403`.
- Odgovor je gzip, `Cache-Control: max-age=60`, ima `ETag` i `Last-Modified`.
- Zaglavlje kaže `charset=ISO-8859-1`, a XML deklaracija `utf-8`; hrvatska slova dolaze kao numerički entiteti (`&#263;`). Parser mora poštovati XML deklaraciju.
- Ograničenje broja zahtjeva nije navedeno u odgovoru.

## Otvorena pitanja iz plana

**Šalju li brojila broj vozila, brzinu i vrstu vozila?** Da, sve:

| Polje | Tip | Razdoblje |
| --- | --- | --- |
| `vehicleFlowRate` | vozila/h | 3600 s (klizni sat) |
| `pcuFlowRate` | PAJ/h | 3600 s |
| `percentageLongVehicles` | % dugih vozila | 3600 s |
| `averageVehicleSpeed` | km/h | 60 s |
| `occupancy`, `concentrationOfVehicles`, `averageTimeHeadway` | | 60 s |

**Koliko ima mjerača i jesu li odvojeni po smjeru i traku?** 1710 brojila: A1 638, A3 366, A6 228, A4 158, A7 146, A11 84, A5 72, A10 16, Bina-Istra 6 (zastarjeli). Svako je u `measurementSiteTableData`:

- cesta i kilometar za 1735 zapisa, smjer (`aligned`/`opposite`) za 1506 brojila, koordinate za 1474;
- svako brojilo je jedan trak: brojila s istom cestom, kilometrom i smjerom čine mjerni presjek (889 presjeka; najčešće 2 traka, ponekad 3 ili 4);
- 211 brojila nema kilometar ni smjer, ali ime nosi dionicu i mjesto (`MQ106_IVR:4001:Bregana - Lučko:Ivanja Reka`), pa se smještaju ručno ili po imenu.

**Za koje relacije postoji vrijeme putovanja?** 196 dionica od čvora do čvora, po smjeru (npr. `TT:A3:IVR:4101` Bregana → Samobor, 2511 m). Uz trenutno vrijeme HAC šalje i `freeFlowTravelTime`, `normallyExpectedTravelTime`, `freeFlowSpeed` i trend. Svaka dionica ima početni i završni čvor s koordinatama u `predefinedLocationData`.

**Kolika je pojedina XML datoteka?** Vidi tablicu. Uz 4 živa izvora svakih 5 min: ≈ 3,9 MB × 288 = **≈ 1,1 GB dnevno, ≈ 2,3 GB za 48 h** raspakiranog XML-a u R2, plus ≈ 5,3 MB statičnih tablica dnevno.

**Postoji li ograničenje broja zahtjeva?** Nije objavljeno; CDN predmemorija od 60 s znači da češći dohvat nema smisla.

**Smije li se XML javno posluživati?** Čeka pisanu potvrdu.

## Kvaliteta podataka brojila

Iz jednog snimka (1714 zapisa):

- **Zastarjela mjerenja:** 1114 mlađih od 5 min, 408 starijih od sata, 190 starijih od dana (najstarije iz 2023.). Obrada odbacuje mjerenja starija od zadnjeg dohvata.
- **Brzina 0** u 599 zapisa, i uz protok > 0: u zadnjoj minuti nije prošlo vozilo. Tretirati kao „nema mjerenja”.
- **Brzina 1** je također oznaka greške: neka brojila je šalju cijeli dan i uz 500+ voz/h, dok vrijeme putovanja na istoj dionici daje oko 130 km/h. Tretirati kao „nema mjerenja”; brzina se tada računa iz vremena putovanja.
- **Brzina 255** (3 zapisa) je oznaka greške; brzine > 200 odbaciti.
- **Protok 18 210 i 16 217 vozila/h** na A3 41055/41056: nemoguće za jedan trak, odbaciti iznad praga.
- **Duplikati** istog ID-ja i vremena u istoj datoteci (Bina-Istra).
- 19 brojila šalje samo protok, bez brzine.

## Meteo postaje

200 postaja (195 ima lokaciju u tablici): brzina i udari vjetra, smjer vjetra, temperatura zraka i kolnika, rosište, vlažnost, vidljivost, oborine, stanje kolnika. Svježe (< 15 min) je 137, a 82 su starije od dana. Brzina 65535 je oznaka greške.

Vjetar je po svemu sudeći u m/s, iako DATEX propisuje km/h: vrijednosti su u koracima od 0,1, a medijan udara 22. 12. 2026. (113 postaja) bio je 2,6 prema 1,7 m/s u modelu GFS. Parser množi s 3,6. Provjeriti pri prvoj buri s HAC-ovim objavama.

## Događaji

- 180 zapisa: vremenski uvjeti 81, radovi 26, vozilo na cesti 26, prepreka 20, nesreća 17, neuobičajen promet 5, upravljanje trakovima 4, životinja 1.
- Opis na hrvatskom i engleskom, koordinate za prikaz, cesta, kilometar i smjer.
- Završeni događaji ostaju u skupu kao `suspended` s `overallEndTime`, pa se kraj događaja ne mora pogađati.

## Utjecaj na funkcionalnosti

| Funkcionalnost | Promjena |
| --- | --- |
| Udio teretnih vozila | Radi (`percentageLongVehicles`) |
| Vozila na sat | Izvor šalje klizni satni protok, pa satna vrijednost = očitanje na kraju sata, a ne prosjek 12 očitanja |
| Slobodna vožnja i uobičajeno trajanje | HAC ih već računa; vlastiti izračun služi kao provjera |
| Dionice (faza 3) | Dionice vremena putovanja su gotove dionice od čvora do čvora; treba još samo linija ceste između čvorova |
| Popunjenost parkirališta | **Otpada**: `parkingStatusData` ima samo 2 odmorišta, zadnje ažurirana 2024. i 9/2026. |
| Vjetar i vrijeme | Radi: 137 živih postaja, s položajem na cesti |
| Engleski jezik | Opisi događaja već postoje na engleskom |

## Još treba

- Naziv skupa za HAC kamere (nije pogođen).

## Neispravna i nepotpuna brojila (22. 12. 2026.)

- Neka mjerna mjesta u HAC-ovu popisu imaju samo jedan trak (npr. A3 Novska–Okučani: 11, 55, 313 i 19 voz/h na istoj dionici). Ne ulaze u medijan ako dionica ima mjesto s više trakova.
- A7 Križišće–Hreljin: jedno mjesto noću šalje do 3.014 voz/h po traku i nasumične brzine, drugo 13 voz/h. Granica po traku je 2.600 voz/h; kad si dva mjesta proturječe više od 2×, dionica nema vrijednost s brojila (brzina dolazi iz vremena putovanja).

## Promjenjivi znakovi (22. 12. 2026.)

- 4027 znakova uživo; 4021 se spaja s tablicom lokacija po `vmsUnitIdentifier` (ne po `id`), 2878 ima koordinate.
- Znakovi koji rade stoje na oko 685 mjesta: ograničenje 80 ili manje na 121, 100 na 157, klizava cesta na 170, zatvoren trak na 90.
- `timeLastSet` je zadnja promjena, ne vrijeme mjerenja. Zatvoren trak je u zadnja 24 h postavljen na samo 4 mjesta, pa treba provjeriti jesu li ostali stvarni.
- Prikaz: zatvoren trak samo ako je postavljen u zadnja 3 dana, ostali simboli do 60 dana. Zabrane za kamione su samo u popisu, ne na karti.
- 1133 znaka javlja da ne radi.
- Poslužitelj vraća 403 i za nepostojeće ime skupa, pa 403 ne znači da skup postoji.

## Zarada od cestarine

- Službeni iznosi (bez PDV-a) prepisani su iz HAC-ovih izvještaja u `apps/web/lib/official.ts`. Svake godine dodati novu godinu s
  [hac.hr](https://www.hac.hr/hr/cestarina/izvjestaj-o-naplacenim-cestarinama).
- Naša dnevna procjena (`pipeline/src/revenue.ts`): vozila × cijena dionice iz cjenika, bez PDV-a i bez ENC popusta.
- A11 je bez naplate od 29. 12. 2020.; trenutno do 30. 6. 2027. (`FREE_ROAD` u `packages/shared/src/public.ts`). Kad Vlada produlji mjeru, promijeniti datum.
- HAC objavljuje i mjesečni promet po autocestama s udjelom teških vozila (PDF, od 2015.).

## Svi odobreni skupovi (24. 12. 2026.)

Točan naziv svakog skupa piše na njegovoj stranici u katalogu `https://www.promet-info.hr/hr/datasets` (`datasets_details?id=…`). Od 141 naziva 137 vraća `200`. Ne rade: `b2b.hc.roadworks.datex` (401; isti podaci u v3, `b2b.hc.roadworks.datex3`, rade), `b2b.hc.roadnetwork.wfs` i `b2b.ojp.openapi` (404 na osnovnoj adresi). `b2b.siri.service` odgovara na SIRI zahtjev POST-om, ali nema podataka za većinu linija.

| Skup | Sadržaj |
| --- | --- |
| `b2b.azm.counters.datex` | A2: 42 brojila (po traku), protok, brzina i udio dugih vozila, prozor 60 s |
| `b2b.azm.vms.table.datex`, `b2b.azm.vms.status.datex` | A2: 52 nosača, 170 znakova, sa stacionažom |
| `b2b.azm.weather.datex` | A2: 12 senzora na 6 mjesta |
| `b2b.azm.events.datex`, `b2b.azm.roadworks.datex` | rade, ali su u trenutku provjere bili prazni |
| `b2b.bina.toll-stations.geojson` | A8/A9: 26 točaka s oznakama portala; bez prometa |
| `b2b.hac.toll-stations.geojson` | 77 naplatnih postaja |
| `b2b.hac.truckparking.excel` | parkirališta za kamione: broj mjesta, sigurnost, oprema |
| `b2b.hac.cameras` | 386 kamera (adrese slika), od toga 18 na `kamere.binaistra.com` |
| `b2b.hak.cameras.geojson.hr_HR` | 518 kamera; identično kao `b2b.cameras.geojson.hr_HR` |
| `b2b.hak.events.geojson.hr_HR`, `b2b.hak.roadworks.geojson.hr_HR` | 66 događaja i 106 radova, tekst i točka |
| `b2b.hc.events.datex` | 11 događaja na državnim cestama |
| `b2b.counters.geojson.full.hr_HR` | državne ceste: 1094 brojila, prozor uglavnom 5 min |
| `b2b.weather.datex`, `b2b.wind.datex` | državne ceste: 30-ak postaja; vjetar prazan |
| `b2b.gtfs.{zet,hz,jl,at,osijekgpp,pulapromet,karlovac}`, `b2b.netex.timetable.*` | vozni redovi; kalendari HŽ-a, Autotroleja i Pulaprometa istekli su 2025. |
| `b2b.zagreb.*` | stajališta, garaže, bicikli, kamere: samo lokacije |

## Dodatni izvori (24. 12. 2026.)

- **A2 (AZM):** 42 brojila s jednominutnim očitanjima, 12 meteo senzora, 52 portala sa znakovima. Protok po minuti previše skače, pa je uživo samo brzina; vozila su iz zadnjeg punog sata. Brojila nemaju tablicu mjesta: položaji su u `data/network/a2-sensors.json`, a dionice A2, A8 i A9 gradi `pipeline/src/concessions.ts` iz OpenStreetMapa.
- **A8 i A9 (Bina-Istra):** nema javnih brojila. Stanja znakova ne mijenjaju se od svibnja 2025., pa se ne prikazuju. Cijene cestarine su u HAC-ovu cjeniku.
- **Čvor Novigrad** postoji na A1 i na A9; na A9 se zove `NOVIGRAD (ISTRA)`. Matulji (A8) i Učka (A7) isti su čvor.
- **Kamere:** neke HAC-ove slike stoje mjesecima. Obrada svaka 3 sata provjerava `last-modified` i izostavlja starije od sat vremena. HAK to zaglavlje ne šalje.
- **HAK događaji** uglavnom ponavljaju HAC-ove bez zajedničke oznake; prikazuju se samo gdje upravitelj nema svoj (`withoutTwins`).
- **Državne ceste:** brojila Hrvatskih cesta (5 min) uz D1, D3, D7, D8, D66, D75 i druge; graf je `data/network/old-roads.json`. Uz A3 istočno od Zagreba nema prikladne ceste u tom skupu.
- **Parkirališta za kamione:** HAC-ova tablica je iz 2017.; objavljuju se samo mjesta i sadržaji, bez kontakata.

## Državne ceste (27. 12. 2026.)

- **Mreža:** `data/network/state-network.json` (209 cesta iz OpenStreetMapa i 446 brojila) gradi naredba `network` iz `reference/osm-state-roads.json.gz`; trakovi s položajima su u `data/network/state-lanes.json`. Oznake SVIL s nastavkom `_n_n_n_n` su razredi vozila i preskaču se.
- **Obavijesti Hrvatskih cesta:** `b2b.hc.events.datex3` i `b2b.hc.roadworks.datex3`, s linijom dionice. Oznaka ceste često nedostaje, pa se čita iz teksta („DC8”). HAK te obavijesti ponavlja od riječi do riječi pod drugim oznakama; prepoznaju se po tekstu.
- **Vjetar:** `b2b.weather.datex` šalje km/h, osim postaja na Pelješcu, koje šalju m/s.
- **Brojila** šalju `0` i `255` kad ne mjere brzinu, a neka mjesecima ponavljaju isto očitanje.
- **Kamere HAK-a** izvan autocesta: granični prijelazi, trajektne luke, mostovi i dio cesta (oko 150).

## Javni prijevoz (28. 12. 2026.)

- **Vrijede:** ZET do 31. 3. 2027., Osijek do 2029., Karlovac i Jadrolinija do 31. 12. 2026. **Istekli:** HŽ (14. 12. 2025.), Autotrolej (31. 12. 2025.), Pulapromet (7. 9. 2025.).
- **Jadrolinija** za kraj 2026. ima polaske samo za liniju 310; ostali su završili s ljetom.
- **ZET:** `stop_times` ima 167 MB raspakirano, pa se čita redak po redak. Usluge su samo u `calendar_dates`.
- **Osijek i Pula** pišu nazive velikim slovima. Karlovac nema nadređenih stajališta. Putanje linija imaju samo ZET i Pulapromet.
- **Grad Zagreb:** garaže i stajališta su u HTRS96/TM (EPSG:3765), biciklistički podaci u EPSG:3857; staze su ograničene na 2000 zapisa. Popis nadzornih kamera nema slike.
