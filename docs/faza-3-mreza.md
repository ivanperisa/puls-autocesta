# Faza 3: mreža dionica

Stanje 22. 12. 2026. Izvori: `b2b.hac.predefinedLocationData`, `b2b.hac.measurementSiteTableData` i OpenStreetMap.

## Rezultat

| | Broj |
| --- | --- |
| Dionice (HAC-ove dionice vremena putovanja, po smjeru) | 211 |
| od toga za kartu | 205 |
| od toga složene (pokrivene kraćima, samo za vrijeme putovanja) | 6 |
| Dionice s geometrijom iz OSM-a | 211 |
| Brojila s dionicom | 1489 od 1744 |
| Dionice za kartu bez brojila | 10 |

Datoteke: `data/network/segments.geojson` (55 KB gzip), `data/network/report.json` (provjere i razlozi), `data/network/sensor-overrides.json` (ručne ispravke).

## Kako nastaje

1. **Dionice.** Svaka linearna lokacija `TT:…` postaje dionica: cesta, čvor od–do i HAC-ova stacionaža (`distanceAlong`, metri od početka ceste) na oba kraja. ID je `a1-bosiljevo-2-ogulin`.
2. **Smjer** se uzima iz stacionaže (raste = `increasing`), ne iz HAC-ove oznake `aligned/opposite`: na A4 su sve dionice označene kao `opposite`, iako polovica ide u smjeru rasta.
3. **Složene dionice.** Ako kraće dionice iste ceste i smjera pokrivaju barem 90 % duže (npr. Zagreb Istok–Rugvica = Zagreb Istok–Otok Svibovski + Otok Svibovski–Rugvica), duža se ne crta i ne dobiva brojila.
4. **Brojila** idu na dionicu iste ceste i smjera čija stacionaža ih sadrži, uz toleranciju od 1 km. Smjer brojila: `aligned` = rast stacionaže. Provjera na geometriji: 1183 brojila leže bliže svom kolniku, 195 bližem suprotnom (središnji razdjelni pojas, netočne koordinate), 68 podjednako.
5. **Geometrija.** Iz OSM-a se za svaku cestu izvuku oba kolnika kao jednosmjerne linije. HAC-ove točke čvorova služe kao sidra koja vežu stacionažu uz udaljenost duž linije. Sidro koje je dalje od 400 m od kolnika ili ne slijedi redoslijed ostalih odbacuje se, a taj čvor se smješta prema stacionaži. Dionice se režu iz iste linije, pa se nastavljaju jedna na drugu bez praznina. Linije se pojednostavljuju na 8 m.

## Zašto OSM, a ne WFS Hrvatskih cesta

WFS nije isproban: adresa servisa nije pronađena među dopuštenim izvorima. OSM ima ono što karta treba: autoceste su ucrtane kao dva odvojena jednosmjerna kolnika, pa svaki smjer dobiva svoju liniju. Uvjet je navođenje izvora („© OpenStreetMap contributors”, ODbL), zapisano u `attribution` GeoJSON-a.

Overpass odbija veze iz cloud sandboxa, pa preuzimanje radi GitHub Actions (`osm` workflow) i sprema `reference/osm-motorways.json.gz` u R2.

## Greške u HAC-ovim podacima

| Problem | Primjer | Rješenje |
| --- | --- | --- |
| Oznaka smjera netočna | A4: sve dionice `opposite` | smjer iz stacionaže |
| Čvor na krivom mjestu | A11 Velika Gorica 1 km od Odre umjesto 7 km; A10 Metković 18 km od Ploča | sidro se odbacuje, čvor prema stacionaži |
| Isti čvor na dvije točke | kraj jedne i početak sljedeće dionice do ~400 m razmaka | oba sidra se prihvaćaju, uzima se prosjek |
| Stacionaža ne odgovara duljini | A3 oko Zagreba (Buzin–Jakuševec 0,64 km, stvarno ~1,6 km), A7 oko Rijeke | crta se između stvarnih čvorova; `lengthRatio` u GeoJSON-u to pokazuje |

## Brojila bez dionice (255)

| Razlog | Broj |
| --- | --- |
| Bez ceste, stacionaže ili smjera u tablici lokacija (uključuje A8 i A9, koje ne vodi HAC) | 221 |
| A1 južno od Ploča (km 473–481, Zagvozd–Vrgorac–Ploče): HAC još nema dionicu vremena putovanja | 28 |
| A5 km 3–5, prije prve dionice (GP Branjin Vrh) | 6 |

Popis po brojilu je u `report.json` → `unmatched`.

## Obrada

- `hourly/segments/{datum}.json.gz`: po dionici i satu medijan mjernih presjeka (vozila na sat, brzina, udio teretnih), `sampleCount` i broj presjeka.
- Događaji dobivaju `segmentIds`: najbliža dionica iste ceste unutar 300 m, samo u smjeru događaja ako je poznat. Na trenutnim podacima 165 od 180 događaja ima dionicu; ostali su na priključcima ili izvan autoceste.
- `puls-public/network/segments.geojson` se objavljuje kad se promijeni.
