# Puls autocesta

Karta i statistika prometa na HAC-ovim autocestama, bez servera i baze. Plan: [docs/plan.md](docs/plan.md).

## Stanje

| Dio | Stanje |
| --- | --- |
| `packages/shared` | Zod sheme, vremenska zona `Europe/Zagreb` (dani od 23 i 25 sati), satni agregati, uobičajena vrijednost, odstupanje, kašnjenje |
| `workers/collector` | Faza 1: dohvat brojila, događaja, vremena putovanja i meteo postaja svakih 5 min, lokacija i odmorišta jednom dnevno, odbacivanje praznih/HTTP/ne-XML odgovora, spremanje u `puls-raw`, prekidač za isključivanje |
| Faza 0 | Uglavnom gotova: [docs/faza-0-nalazi.md](docs/faza-0-nalazi.md). Nedostaje naziv skupa za kamere |
| `packages/shared/src/datex` | DATEX II parseri za brojila, lokacije, događaje, vrijeme putovanja, dionice i meteo; rade i u pregledniku |
| `pipeline` | Faza 2: satna obrada zadnja 3 sata (mjerenja, satni agregati po mjernom presjeku i dionici, vrijeme putovanja, meteo, događaji s dionicama, `status.json`, zaštita od 8 GB) |
| `data/network` | Faza 3: 211 dionica od čvora do čvora po smjeru, s geometrijom iz OSM-a i mjeračima: [docs/faza-3-mreza.md](docs/faza-3-mreza.md) |
| `apps/web/` | Još nije počelo |

## Lokalno

```sh
pnpm install
pnpm test
pnpm typecheck
```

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
- **Brzina:** prosjek minutnih brzina ponderiran protokom; brzina 0 znači da u minuti nije prošlo vozilo i ne ulazi u prosjek.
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

- `PUBLISH_LIVE` ostaje `"false"` dok HAC i Hrvatske ceste pisano ne potvrde objavu.
- Collector preskače dohvat dok u `puls-raw` postoji objekt `control/collection-disabled`.
- Prijava je HTTP Basic (potvrđeno: `401` s `WWW-Authenticate: Basic`).
- Naziv skupa za kamere još nije poznat; vidi `TODO` u `workers/collector/src/collect.ts`.
- XML primjere prije commita ručno pregledati i umanjiti; `.gitignore` propušta `*.xml` samo u `fixtures/`.
