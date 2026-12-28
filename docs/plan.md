# Puls prometa: plan implementacije

Dec 18, 2026 · @Ivan Periša

Puls prometa je besplatna web aplikacija s kartom i statistikom prometa na HAC-ovim autocestama. Radi bez servera i baze: statistika se računa unaprijed i poslužuje kao JSON. Procjena je 108–148 sati rada, a smislena statistika traži još 2–4 tjedna prikupljanja.

## Cilj i opseg

Korisnik u nekoliko sekundi vidi gdje je gužva, je li to neuobičajeno i kada je bolje krenuti.

- **Pokrivenost:** autoceste kojima upravlja HAC. A2 i Bina-Istra dolaze kasnije.
- **Trošak:** 0 € mjesečno, uz postojeću domenu.
- **Svježina:** stanje uživo do 5 minuta, statistika do sat vremena.
- **Izvan opsega:** korisnički računi, navigacija, reklame i naplata.

## Funkcionalnosti

Sve funkcionalnosti ulaze u prvo izdanje. Neke se pune tek kad se skupi dovoljno podataka; do tada prikazuju koliko još nedostaje.

### Karta i trenutno stanje

| Funkcionalnost | Što korisnik dobiva | Podaci |
| --- | --- | --- |
| Karta dionica | Autoceste obojene po odabranoj mjeri, odvojeno po smjeru | Brojila, geometrija |
| Izbor mjere | Broj vozila na sat, brzina ili odstupanje od uobičajenog | Brojila |
| Događaji i radovi | Ikone na karti, opis, trajanje i filtar po vrsti | Događaji |
| Panel dionice | Trenutne vrijednosti, smjer i vrijeme zadnjeg mjerenja | Brojila, događaji |
| Graf zadnja 24 sata | Kretanje prometa i brzine po satima | Satni agregati |
| Oznaka svježine | Upozorenje kada podaci kasne ili mjerač ne šalje | Status prikupljanja |
| Mobilni prikaz | Karta preko cijelog ekrana i panel koji se izvlači odozdo | – |
| Dijeljenje | URL čuva dionicu, mjeru i položaj karte | – |

### Statistika i cestarina

| Funkcionalnost | Što korisnik dobiva | Podaci |
| --- | --- | --- |
| Heatmap sat × dan | Kada je dionica najopterećenija | Satni agregati |
| Danas i uobičajeno | Današnja krivulja uz medijan i raspon za isti dan u tjednu | Satni agregati |
| Klizač kroz vrijeme | Animacija mreže kroz odabrani dan | Satni agregati |
| Vrijeme putovanja | Trenutno trajanje, kašnjenje i uobičajeno trajanje | Vrijeme putovanja |
| Najbolji sat za polazak | Sati s najmanjim uobičajenim kašnjenjem | Vrijeme putovanja |
| Usporedba dionica | Do tri dionice na istom grafu | Satni agregati |
| Ljestvice | Najprometnije, najsporije i najneobičnije dionice | Dnevni agregati |
| Rekordi | Dani i sati s najviše vozila otkad traje prikupljanje | Dnevni agregati |
| Udio teretnih vozila | Postotak po dionici i satu, ako brojila razlikuju vrste | Brojila |
| Kalkulator cestarine | Cijena od ulaza do izlaza po kategoriji vozila | Cjenik |
| Cestarina po kilometru | Karta i ljestvica najskupljih relacija | Cjenik, geometrija |

### Dublja analiza i dodatni slojevi

| Funkcionalnost | Što korisnik dobiva | Podaci |
| --- | --- | --- |
| Smjer prema moru i natrag | Kada se sezonski tok okreće | Najmanje jedno ljeto |
| Praznici i vikendi | Usporedba s običnim tjednom | Kalendar, agregati |
| Vjetar i vrijeme | Sloj na karti i veza s brzinom prometa | Meteo postaje |
| Učinak događaja | Koliko je promet odstupio tijekom nesreće ili radova | Događaji, brojila |
| Povijest cestarina | Kako su se cijene mijenjale | Dnevne snimke cjenika |
| Prognoza prometa | Očekivano stanje za idućih 7 dana, s rasponom | Nekoliko mjeseci podataka |
| Parkirališta i odmorišta | Lokacije i popunjenost | HAC parkirališta |
| Kamere | Trenutna slika uz dionicu, ako uvjeti dopuštaju | HAC kamere |
| Preuzimanje CSV-a | Agregati za odabranu dionicu, ako uvjeti dopuštaju | Satni agregati |
| Engleski jezik | Sučelje za strane vozače | – |

### Kada se što popuni

| Podaci | Što tada radi |
| --- | --- |
| Odmah | Karta, događaji, vrijeme, parkirališta, kamere, cestarina |
| 1 dan | Graf zadnja 24 sata, klizač kroz dan |
| 2–4 tjedna | Heatmap, odstupanje od uobičajenog, kašnjenje, najbolji polazak |
| 8 tjedana | Pouzdana prognoza za obične dane, učinak događaja |
| Jedno ljeto | Smjer prema moru i natrag |
| Godina dana | Prognoza za praznike i sezonu, usporedba godina |

## Arhitektura

Prikupljanje, obrada i prikaz su odvojeni, pa kvar jednog dijela ne ruši ostale. Aplikacija nema vlastiti API.

*Diagram: Preglednik čita samo gotove datoteke (Tok podataka od izvora do preglednika)*

- **Worker radi samo kopiranje.** XML ne parsira, jer besplatni plan daje 10 ms procesorskog vremena po pokretanju.
- **Dva su bucketa.** Sirovi XML i detaljna mjerenja ostaju privatni, a javno je samo ono što aplikacija prikazuje.
- **Stanje uživo parsira preglednik.** Tako je svježe do 5 minuta iako se obrada pokreće svaki sat.
- **Sve je u TypeScriptu.** Parser i tipovi dijele se između obrade i web aplikacije.

| Dio | Tehnologija |
| --- | --- |
| Web | Next.js sa `output: "export"`, Cloudflare static assets |
| Karta | MapLibre GL, OpenFreeMap |
| Grafovi | Observable Plot; heatmap kao vlastiti SVG |
| Prikupljanje | Cloudflare Worker, Cron Trigger |
| Obrada | Node.js skripte u GitHub Actionsu |
| Pohrana | Cloudflare R2 |
| Provjera podataka | Zod |
| Testovi | Vitest, Playwright |

## Izvori podataka

Temelj su brojila, događaji i geometrija; ostali izvori dodaju zasebne slojeve. Sadržaj XML-a još nije provjeren, pa je to prvi zadatak.

| Izvor | Pristup | Osvježavanje | Uloga |
| --- | --- | --- | --- |
| [HAC Brojila prometa](https://www.promet-info.hr/hr/datasets_details?id=3575d550-375f-477e-ba77-fea77dfa13c2) | `b2b.hac.trafficData`, prijava | do 1 min | Broj vozila i brzina |
| [HAC Događaji i radovi](https://www.promet-info.hr/hr/datasets_details?id=0d823ede-bcaf-4ea3-b7d9-09f02fe83b3b) | `b2b.hac.situationData`, prijava | do 1 min | Nesreće, radovi, zatvaranja |
| [HAC Vrijeme putovanja](https://www.promet-info.hr/hr/datasets_details?id=c6909c16-0aa7-4e6a-8007-8cf95d380671) | `b2b.hac.travelTimeData`, prijava | do 1 min | Kašnjenja i najbolji polazak |
| [HAC meteo, senzori, parkirališta](https://www.promet-info.hr/hr/datasets) | Iz kataloga, prijava | Provjeriti | Vjetar i lokacije mjerača |
| [HAC naplatne postaje](https://www.promet-info.hr/hr/datasets_details?id=d8e733ef-f4fb-4c68-9398-fe33ddb41b84) | GeoJSON, prijava | rjeđe od godišnje | Ulazi i izlazi |
| [HAC cjenik](https://data.gov.hr/ckan/dataset/66907a6f-29e5-4923-a3d0-d0f94ab8eaca/resource/e5bcb7bf-c12e-41f8-b0c4-d3fbc6799490/download/api-cjenik-cestarine.pdf) | `GET /api-tp/v1/toll-prices`, token iz PDF-a | Nije navedeno | Cestarina |
| [Mreža javnih cesta](https://www.promet-info.hr/hr/datasets) | WFS Hrvatskih cesta | Provjeriti | Geometrija, prvi izbor |
| OpenStreetMap | Overpass, uz navođenje izvora | Po potrebi | Geometrija, rezerva |

Prva tri skupa su DATEX II XML na adresi `https://b2b.promet-info.hr/dc/<naziv>`.

### Otvorena pitanja

Odgovori: [faza-0-nalazi.md](faza-0-nalazi.md).

- [x] Šalju li brojila broj vozila, brzinu i vrstu vozila, i za koje razdoblje?
- [x] Koliko ima mjerača i jesu li odvojeni po smjeru i traku?
- [x] Za koje relacije postoji vrijeme putovanja?
- [x] Kolika je pojedina XML datoteka?
- [x] Postoji li ograničenje broja zahtjeva?
- [x] Smije li se zadnji XML javno posluživati i smiju li se objaviti agregati?

Opći [uvjeti korištenja](https://www.promet-info.hr/hr/copyright) dopuštaju nekomercijalnu reprodukciju uz izvor „Nacionalna pristupna točka RH”. Za zadnja dva pitanja treba pisana potvrda: javnost@hrvatske-ceste.hr i info@hac.hr.

## Model podataka

Statistika se računa iz satnih agregata, a ne iz sirovog XML-a. Zato se XML može brzo brisati.

### Repozitorij

```text
puls-autocesta/
  apps/web/              Next.js aplikacija
  workers/collector/     dohvat i spremanje XML-a
  pipeline/
    src/hourly.ts        XML → mjerenja → satni agregati
    src/nightly.ts       statistika, ljestvice, rekordi
    src/tolls.ts         dnevni cjenik
    src/geometry.ts      dionice i povezivanje mjerača
  packages/shared/       tipovi, Zod sheme, DATEX II parser
  fixtures/              umanjeni XML primjeri za testove
  .github/workflows/     hourly, nightly, deploy
```

### Pohrana

| Bucket i putanja | Sadržaj | Čuvanje |
| --- | --- | --- |
| `puls-raw/xml/{izvor}/{datum}/{vrijeme}.xml` | Izvorni odgovor | 48 sati |
| `puls-raw/measurements/{izvor}/{datum}/{sat}.jsonl.gz` | Normalizirana mjerenja | 90 dana |
| `puls-raw/hourly/{izvor}/{datum}.json.gz` | Satni agregati (dnevne datoteke, UTC) | Trajno |
| `puls-raw/reference/{tablica}.json.gz` | Zadnja tablica lokacija, dionica i odmorišta | Prepisuje se |
| `puls-raw/events/{mjesec}.json.gz` | Događaji s početkom i krajem | Trajno |
| `puls-raw/tolls/{datum}.json` | Cjenik, samo kad se promijeni | Trajno |
| `puls-public/live/{izvor}.xml` | Zadnje stanje | Prepisuje se |
| `puls-public/network/segments.geojson` | Dionice | Prepisuje se |
| `puls-public/network/day/{datum}.json` | Cijela mreža po satima, za klizač | Trajno |
| `puls-public/segments/{id}.json` | Statistika jedne dionice | Prepisuje se |
| `puls-public/rankings.json`, `tolls.json`, `status.json` | Ljestvice, cestarina, stanje sustava | Prepisuje se |

### Glavni zapisi

```ts
type Segment = {
  id: string;              // npr. "A1-karlovac-bosiljevo-jug"
  road: string;
  fromJunction: string;
  toJunction: string;
  direction: "increasing" | "decreasing";
  lengthKm: number;
  sensorIds: string[];
};

type HourlyTraffic = {
  segmentId: string;
  hourUtc: string;
  vehiclesPerHour: number | null;
  averageSpeedKmh: number | null;
  heavyVehicleShare: number | null;
  sampleCount: number;     // najviše 12 uz dohvat svakih 5 min
};

type RoadEvent = {
  id: string;
  type: "accident" | "roadworks" | "closure" | "weather" | "other";
  segmentIds: string[];
  startedAtUtc: string;
  endedAtUtc: string | null;
  description: string;
};
```

Sva vremena spremaju se u UTC-u, a grupiraju i prikazuju u zoni `Europe/Zagreb`. Testovi moraju pokriti dane s 23 i 25 sati.

## Faze implementacije

Prikupljanje ide u rad prije sučelja, jer se propušteni podaci ne mogu nadoknaditi. Faza 3 može teći usporedno s fazama 1 i 2. Sati su gruba procjena.

### Faza 0: provjera podataka (4–6 h)

- [x] Otvoriti račun na promet-infu
- [ ] Preuzeti po jedan odgovor za brojila, događaje, vrijeme putovanja, meteo, parkirališta, kamere i lokacije senzora
- [x] Preuzeti cjenik i zapisati njegovu strukturu
- [x] Odgovoriti na tehnička otvorena pitanja
- [x] Poslati upit o objavi podataka HAC-u i Hrvatskim cestama

**Gotovo kada:** znaš koja polja postoje i koje funkcionalnosti otpadaju.

### Faza 1: prikupljanje (6–8 h)

- [x] Napraviti buckete `puls-raw` i `puls-public`
- [x] Napisati Worker koji svakih 5 minuta dohvaća pet izvora (brojila, događaji, putovanja, meteo, parkirališta) neovisno jedan o drugome
- [x] Podatke za prijavu spremiti kao Worker secrets
- [x] Odbaciti prazan odgovor, HTTP grešku i sadržaj koji nije XML
- [x] Postaviti pravilo koje XML briše nakon 48 sati
- [x] Zadnje stanje objavljivati tek nakon potvrde uvjeta

**Gotovo kada:** 24 sata radi bez rupe duže od 15 minuta i bez prekoračenja CPU limita.

### Faza 2: obrada (12–16 h, nakon faze 1)

- [x] Napisati DATEX II parser i testirati ga na spremljenim primjerima
- [x] Normalizirati mjerenja i ukloniti duplikate po mjeraču i vremenu mjerenja
- [x] Računati satne agregate
- [x] Pratiti početak, izmjene i kraj događaja
- [x] Pokretati obradu u 17. minuti svakog sata i svaki put obuhvatiti zadnja 3 sata
- [x] Zapisivati `status.json` s vremenom zadnjeg uspjeha po izvoru

**Gotovo kada:** ponovno pokretanje za isti sat daje isti rezultat, a propušteni sat se sam nadoknadi.

### Faza 3: geometrija (10–14 h, nakon faze 0)

- [x] Usporediti WFS javnih cesta i OpenStreetMap: odabran OSM (vidi [faza-3-mreza.md](faza-3-mreza.md))
- [x] Podijeliti autoceste na dionice od čvora do čvora, po smjeru
- [x] Povezati svaki mjerač s najbližom dionicom i smjerom
- [x] Ručno ispraviti iznimke u `sensor-overrides.json` (zasad nije trebalo)
- [x] Pojednostaviti linije za web

**Gotovo kada:** svaki mjerač ima dionicu ili zapisan razlog zašto je izostavljen.

### Faza 4: karta i sučelje (14–18 h, nakon faza 2 i 3)

- [x] Postaviti kartu, dionice, boje i legendu
- [x] Dodati izbor mjere, događaje i filtre
- [x] Dodati panel dionice i graf zadnja 24 sata
- [x] Parsirati stanje uživo u pregledniku (radi čim se uključi `PUBLISH_LIVE`)
- [x] Riješiti stanja: učitavanje, nema podataka, podaci kasne
- [x] Dodati URL stanje, mobilni prikaz i navigaciju tipkovnicom
- [x] Uz boju koristiti i broj ili oznaku

**Gotovo kada:** na mobitelu se do stanja dionice dolazi u dva dodira.

### Faza 5: statistika (14–18 h, uz 2–4 tjedna podataka)

- [x] Dodati heatmap i usporedbu s uobičajenim danom
- [x] Dodati klizač kroz dan
- [x] Dodati vrijeme putovanja i najbolji polazak
- [x] Dodati usporedbu dionica, ljestvice i rekorde
- [x] Uz svaku statistiku prikazati razdoblje i broj dana

**Gotovo kada:** ručni izračun za tri dionice odgovara prikazanim brojkama.

### Faza 6: cestarina (10–14 h, nakon faza 0 i 3)

- [x] Dnevno dohvaćati cjenik i spremati samo promjene
- [ ] Povezati naplatne postaje iz cjenika i GeoJSON-a
- [x] Napraviti kalkulator, prikaz cijene po kilometru i povijest cijena
- [x] Zadržati zadnji ispravan cjenik kada API ne radi

**Gotovo kada:** deset nasumičnih relacija odgovara cijenama na HAC-ovoj stranici.

### Faza 7: dodatni slojevi (14–20 h, nakon faze 4)

- [x] Dodati sloj vjetra i vremena te ga povezati s brzinom prometa
- [ ] Dodati odmorišta i parkirališta s popunjenošću (odmorišta s brojem mjesta i sadržajima su na karti; popunjenost HAC ne šalje)
- [ ] Dodati kamere uz dionicu, ako uvjeti dopuštaju
- [x] Računati odstupanje prometa tijekom nesreća i radova

**Gotovo kada:** svaki sloj radi neovisno, a kvar jednog izvora ne skriva ostale.

### Faza 8: sezona i prognoza (14–20 h, nakon faze 5)

- [x] Dodati kalendar praznika za Hrvatsku i susjedne zemlje
- [x] Usporediti praznike i vikende s običnim tjednom
- [x] Prikazati omjer smjerova prema moru i natrag
- [x] Napraviti osnovnu prognozu: medijan za dan i sat, s rasponom
- [ ] Isprobati složeniji model tek uz 8 tjedana podataka
- [x] Svaku noć mjeriti pogrešku prognoze i prikazati je korisniku

**Gotovo kada:** prognoza radi za 7 dana, a složeniji model se koristi samo ako griješi manje od osnovnog.

### Faza 9: objava (10–14 h, nakon svih faza)

- [x] Objaviti na `promet.ivanperisa.com`
- [x] Dodati engleski jezik, preuzimanje CSV-a i stranicu o podacima, metodama i ograničenjima
- [x] Dodati provjeru koja javlja kada podaci kasne više od 2 sata
- [ ] Provjeriti performanse, pristupačnost i prikaz na stvarnom mobitelu
- [x] Napisati README s dijagramom i uputama za lokalno pokretanje

**Gotovo kada:** aplikacija tjedan dana radi bez ručne intervencije.

## Izračun statistika

Mjera se prikazuje tek kada ima dovoljno uzoraka; inače piše „nedovoljno podataka”.

| Mjera | Izračun | Najmanje podataka |
| --- | --- | --- |
| Vozila na sat | Prosjek ako izvor šalje protok, zbroj ako šalje broj prolazaka | 9 od 12 uzoraka u satu |
| Prosječna brzina | Prosjek ponderiran brojem vozila | 9 od 12 uzoraka u satu |
| Uobičajena vrijednost | Medijan za isti dan u tjednu i sat, zadnjih 8 tjedana | 3 ista dana |
| Uobičajeni raspon | 25. do 75. percentil | 5 istih dana |
| Odstupanje | (trenutno − uobičajeno) / uobičajeno | Postoji uobičajena vrijednost |
| Slobodna vožnja | 15. percentil vremena putovanja | 14 dana |
| Kašnjenje | Trenutno trajanje − slobodna vožnja, najmanje 0 | Postoji slobodna vožnja |
| Najbolji polazak | Sat s najmanjim medijanom kašnjenja | 3 ista dana |
| Cestarina po kilometru | Cijena / udaljenost po mreži | Obje postaje povezane |

- **Praznici** se izdvajaju iz uobičajenih dana.
- **Više mjerača na dionici:** za protok se uzima medijan mjernih presjeka. Trakovi istog presjeka prvo se zbroje.
- **Učinak događaja** opisuje odstupanje tijekom događaja, ali ne dokazuje uzrok.
- **Rekordi** uvijek navode datum početka prikupljanja.

## Limiti i rizici

Očekivana potrošnja je daleko ispod besplatnih limita; jedina nepoznanica je veličina XML-a.

| Resurs | Besplatno | Očekivano |
| --- | --- | --- |
| [Workers](https://developers.cloudflare.com/workers/platform/limits/) | 100.000 zahtjeva dnevno, 10 ms CPU-a | 288 pokretanja dnevno |
| [R2 zapisi](https://developers.cloudflare.com/r2/pricing/) | 1 milijun mjesečno | Oko 86.000 iz Workera, plus obrada |
| [R2 pohrana](https://developers.cloudflare.com/r2/pricing/) | 10 GB | Oko 2,9 GB XML-a ako je prosjek 1 MB |
| [GitHub Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions) | Standardni runneri za javne repozitorije | Oko 750 pokretanja mjesečno |
| [OpenFreeMap](https://openfreemap.org/) | Bez ograničenja zahtjeva, bez jamstva dostupnosti | Jedna karta po posjetu |

Izračun zapisa: 5 izvora × 288 pokretanja × 30 dana × 2 bucketa = 86.400.

| Rizik | Što napraviti |
| --- | --- |
| R2 naplaćuje prekoračenje i možda traži karticu | Obrada provjerava veličinu i na 8 GB isključuje prikupljanje preko zastavice u R2. Bez kartice: agregati u besplatnom Supabaseu |
| Worker prelazi 10 ms | Svaki izvor staviti u zaseban Cron Trigger; besplatni plan dopušta 5 |
| GitHub kasni ili preskoči pokretanje | Svaka obrada obuhvaća zadnja 3 sata, a XML postoji još 48 |
| [GitHub gasi raspored](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) nakon 60 dana bez aktivnosti | Tjedni commit izvještaja o kvaliteti podataka |
| Objava nije dopuštena | Ostaviti samo odobrene prikaze; do odgovora ništa ne objavljivati |
| Brojila nemaju brzinu ili vrstu vozila | Izbaciti te mjere, a kartu temeljiti na broju vozila |
| Novi sustav naplate mijenja cjenik | Cestarinu držati kao zaseban modul s vlastitom shemom |
| Pristupni podaci procure kroz javni repozitorij | Koristiti samo Secrets, uključiti secret scanning, XML primjere pregledati prije commita |

## Prvi koraci

1. Otvori račun na [promet-infu](https://www.promet-info.hr/hr/login) i preuzmi XML primjere iz faze 0.
2. Pošalji upit o objavi podataka.
3. Provjeri polja i prekriži funkcionalnosti koje podaci ne podržavaju.
4. Pusti Worker u rad čim pristup proradi, pa makar sučelje još ne postojalo.

### Statistika državnih cesta

- Izbor ceste: prekidač Autoceste / Državne, zatim gumbi najvećih cesta i popis svih cesta s pretragom (`RoadPicker`, `RoadFinder`).
- `state/day/{datum}.json` drži sate svakog brojila, a `state/days.json` dnevne zbrojeve (90 dana, samo cijeli dani).
- Ekran (`StateStats`) ima samo Promet i Usporedbu. Zarade nema jer se državne ceste ne naplaćuju.
- Brojilo kojem u danu nedostaje više od dva sata nema dnevni zbroj, da se ne prikaže premalen broj.

### Trajekti

- Treća mreža na karti (`r=T`): 38 linija i njihove luke u `data/network/ferries.json`. Polasci su u `ferry-times.json` (21 dan) dok vrijedi objavljeni red plovidbe.
- Redoslijed luka je iz `b2b.gtfs.jl`; linija 337 (Rapska plovidba) dodana je ručno. Put na moru slaže `pipeline/src/ferries.ts` iz trajektnih ruta OpenStreetMapa.
- `kind: null` (433, 505, 807) znači da nije potvrđeno prima li linija vozila.
- Obavijesti o prekidima plovidbe nema ni u jednom skupu kojem imamo pristup.

### Javni prijevoz

- Četvrta mreža (`r=J`, `b=zet`, `b=zet.s.<stajalište>`, `b=zet.l.<linija>`). Izdaleka samo gradovi i pruge, stajališta tek uz odabran grad i dovoljno blizu.
- Sakupljač noću sprema GTFS i gradske datoteke Zagreba u `puls-raw/gtfs/`. `transit.yml` (4:11 UTC) slaže `transit/index.json`, `transit/<id>/network.json` (linije, stajališta, vozni dani za 11 dana) i `transit/<id>/t<n>.json` (polasci po 40 stajališta).
- Prijevoznik se prikazuje samo dok mu je `validTo` danas ili kasnije; vraća se sam kad objavi novi vozni red.
- Vrijeme je u minutama od ponoći dana kad je vožnja počela, pa može biti veće od 1440.

### Slojevi, postavke, rad bez mreže

- Gumb Slojevi na karti (`Layers`) drži sve filtre; izbor ostaje na uređaju (`useStored`).
- Postavke (`Settings`): izgled, jezik i dijelovi aplikacije koji se mogu isključiti (`lib/parts.ts`). Poveznica na isključeni dio i dalje radi.
- `public/sw.js`: podaci i stranice s mreže, a bez nje zadnje spremljeno; pločice karte iz spremišta.

### Obavijesti

- Worker `puls-push` (svakih 5 min, `workers/push`): nova nesreća, zatvaranje ili zastoj iznad 10 min na spremljenom putu. Prvi pregled samo pamti što već postoji. Od 22 do 6 h ne šalje ništa.
- Pretplate su u `puls-raw/push/<sažetak adrese>.json`; brišu se isključivanjem ili kad preglednik javi da više ne postoje. `puls-web` prosljeđuje `/push/*` vezom među Workerima.
- Tajna `VAPID_PRIVATE` je samo u Workeru; javni ključ je u `wrangler.jsonc`. Novi par ključeva poništava sve pretplate.
- Događaji dolaze iz `now.json` (svakih pola sata), vrijeme putovanja iz `live/travelTimes.xml` (5 min).
