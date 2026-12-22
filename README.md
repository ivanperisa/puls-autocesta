# Puls autocesta

Karta i statistika prometa na HAC-ovim autocestama, bez servera i baze. Plan: [docs/plan.md](docs/plan.md).

```mermaid
flowchart LR
  NAP["promet-info.hr<br/>DATEX II"] -->|svakih 5 min| C["Worker<br/>puls-collector"]
  C -->|xml/…, 48 h| RAW[("R2<br/>puls-raw")]
  RAW --> H["GitHub Actions<br/>hourly (:17)"]
  H -->|measurements/, hourly/, stats/| RAW
  H -->|now.json, segments/, rankings…| PUB[("R2<br/>puls-public")]
  OSM["OpenStreetMap<br/>(osm workflow)"] --> N["network<br/>(data/network)"] --> H
  WEB["apps/web<br/>Next.js export"] -->|deploy-site| PUB
  PUB --> W["Worker<br/>puls-web"] --> U(("preglednik"))
  CHK["check (:47)"] -. "kasni > 2 h" .-> RAW
```

## Stanje

| Dio | Stanje |
| --- | --- |
| `packages/shared` | Zod sheme, vremenska zona `Europe/Zagreb` (dani od 23 i 25 sati), satni agregati, uobičajena vrijednost, odstupanje, kašnjenje |
| `workers/collector` | Faza 1: dohvat brojila, događaja, vremena putovanja i meteo postaja svakih 5 min, lokacija i odmorišta jednom dnevno, odbacivanje praznih/HTTP/ne-XML odgovora, spremanje u `puls-raw`, prekidač za isključivanje |
| Faza 0 | Uglavnom gotova: [docs/faza-0-nalazi.md](docs/faza-0-nalazi.md). Nedostaje naziv skupa za kamere |
| `packages/shared/src/datex` | DATEX II parseri za brojila, lokacije, događaje, vrijeme putovanja, dionice i meteo; rade i u pregledniku |
| `pipeline` | Faza 2: satna obrada zadnja 3 sata (mjerenja, satni agregati po mjernom presjeku i dionici, vrijeme putovanja, meteo, događaji s dionicama, `status.json`, zaštita od 8 GB) |
| `data/network` | Faza 3: 211 dionica od čvora do čvora po smjeru, s geometrijom iz OSM-a i mjeračima: [docs/faza-3-mreza.md](docs/faza-3-mreza.md) |
| `pipeline/src/publish.ts` | Faza 5 i 8: javne datoteke (`now.json`, `segments/{id}.json`, `rankings.json`, `network/day/{datum}.json`, `season.json`, `meteo.json`, `rest-areas.json`, prognoza i njena točnost) |
| `apps/web` | Faze 4, 5, 7, 8 i 9: karta po smjeru, panel dionice, statistika, usporedba, sezona, o podacima, hrvatski i engleski |
| `workers/web` | Poslužuje stranicu (`site/`) i podatke (`/data/*`) iz `puls-public` na [promet.ivanperisa.com](https://promet.ivanperisa.com) |
| `pipeline/src/tolls.ts` | Faza 6: HAC-ov cjenik cestarine jednom dnevno, povijest promjena, približna udaljenost po karti; ako API ne radi, ostaje zadnji ispravan cjenik |

## Lokalno

```sh
pnpm install
pnpm test
pnpm typecheck
# web: podaci s /data (ili NEXT_PUBLIC_DATA_URL), podloga NEXT_PUBLIC_MAP_STYLE (zadano OpenFreeMap positron)
pnpm --filter @puls/web dev
```

## Stranica

- `apps/web` je statički Next.js export (`apps/web/out`). Workflow `deploy-site` ga nakon svakog pusha na `main` (promjene u `apps/web` ili `packages/shared`) gradi i šalje u `puls-public/site/`, istim R2 secretima kao obrada.
- `workers/web` (Worker `puls-web`) poslužuje `site/*` i `/data/*` iz `puls-public`. Dok je `SITE_PUBLIC` `"false"`, svaki zahtjev traži lozinku iz secreta `SITE_PASSWORD` (korisničko ime je svejedno), uz `noindex`. Kod Workera se rijetko mijenja: `cd workers/web && npx wrangler deploy`.
- Objava je dopuštena: `SITE_PUBLIC` i `PUBLISH_LIVE` su `"true"`, stranica je na `promet.ivanperisa.com`. `SITE_PUBLIC` na `"false"` ponovno zaključava stranicu lozinkom.

## Nadzor

- `check` (svaki sat u :47) pada ako je zadnji snimak brojila ili `now.json` stariji od 2 sata; GitHub tada vlasniku šalje e-mail.
- `keepalive` (ponedjeljkom) commita `.github/heartbeat` samo ako repozitorij miruje 45 dana, da GitHub ne ugasi zakazane workflowe.

## Obrada

```sh
# lokalno, nad direktorijem s raw/xml/... i public/
pnpm --filter @puls/pipeline hourly --local ./data --now 2026-12-21T12:17:00Z
# nadoknada do 47 sati unatrag (XML se čuva 48 h)
pnpm --filter @puls/pipeline hourly --hours 24
```

GitHub Actions (`.github/workflows/hourly.yml`) pokreće obradu u 17. minuti svakog sata. Treba tri repository secreta iz R2 API tokena s pravom čitanja i pisanja na oba bucketa: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.

Pravila obrade:

- **Vozila na sat:** HAC šalje klizni satni protok, pa satna vrijednost traka = zadnje očitanje u zadnjih 10 minuta sata. Trakovi istog mjernog presjeka se zbrajaju; ako neki trak iz tablice lokacija ne šalje, protok presjeka je `null`.
- **Brzina:** prosjek minutnih brzina ponderiran protokom; brzina 0 (nije prošlo vozilo) i 1 (oznaka greške) ne ulaze u prosjek. Ako brojila dionice ne daju brzinu, objavljuje se duljina / HAC-ovo vrijeme putovanja (`speedFrom: "travelTime"`).
- **Najmanje 9 od 12 očitanja** u satu po traku, inače su vrijednosti `null`.
- **Događaji** se prate po ID-ju zapisa; završavaju kad HAC da prošlo vrijeme kraja ili kad zapis nestane iz skupa. Dionice događaja: najbliža dionica iste ceste unutar 300 m, po smjeru ako je poznat.
- **Dionica:** medijan mjernih presjeka dionice (`hourly/segments/{datum}.json.gz`). Karta dionica se objavljuje u `puls-public/network/segments.geojson` kad se promijeni.

## Mreža dionica

```sh
# jednom, ili kad se mreža promijeni: GitHub Actions → osm → Run workflow
#   (Overpass ne radi iz cloud sandboxa, pa preuzimanje ide preko Actionsa u R2)
pnpm --filter @puls/pipeline network                # tablice i OSM iz R2
pnpm --filter @puls/pipeline network --xml DIR --osm FILE   # iz lokalnih datoteka
```

Rezultat su `data/network/segments.geojson` i `report.json` (commitaju se). Ručne ispravke idu u `data/network/sensor-overrides.json`: `{ "sensors": { "<id brojila>": "<id dionice>" | null } }`.

## Puštanje collectora u rad

```sh
cd workers/collector
npx wrangler r2 bucket create puls-raw
npx wrangler r2 bucket create puls-public
# XML se briše nakon 48 sati (lifecycle radi u danima, pa 2)
npx wrangler r2 bucket lifecycle add puls-raw delete-xml xml/ --expire-days 2
npx wrangler secret put PROMET_USERNAME
npx wrangler secret put PROMET_PASSWORD
npx wrangler deploy
```

- `PUBLISH_LIVE` je `"true"` (objava dopuštena): zadnji XML ide u `puls-public/live/` za prikaz uživo.
- Collector preskače dohvat dok u `puls-raw` postoji objekt `control/collection-disabled`.
- Prijava je HTTP Basic (potvrđeno: `401` s `WWW-Authenticate: Basic`).
- Naziv skupa za kamere još nije poznat; vidi `TODO` u `workers/collector/src/collect.ts`.
- XML primjere prije commita ručno pregledati i umanjiti; `.gitignore` propušta `*.xml` samo u `fixtures/`.
