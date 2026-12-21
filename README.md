# Puls autocesta

Karta i statistika prometa na HAC-ovim autocestama, bez servera i baze. Plan: [docs/plan.md](docs/plan.md).

## Stanje

| Dio | Stanje |
| --- | --- |
| `packages/shared` | Zod sheme, vremenska zona `Europe/Zagreb` (dani od 23 i 25 sati), satni agregati, uobičajena vrijednost, odstupanje, kašnjenje |
| `workers/collector` | Faza 1: dohvat brojila, događaja i vremena putovanja svakih 5 min, lokacija i odmorišta jednom dnevno, odbacivanje praznih/HTTP/ne-XML odgovora, spremanje u `puls-raw`, prekidač za isključivanje |
| Faza 0 | Uglavnom gotova: [docs/faza-0-nalazi.md](docs/faza-0-nalazi.md). Nedostaju nazivi skupova za lokacije brojila, meteo i kamere |
| `pipeline/`, `apps/web/` | Još nije počelo (ovise o fazi 0) |

## Lokalno

```sh
pnpm install
pnpm test
pnpm typecheck
```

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
- Nazivi skupova za lokacije brojila i meteo još nisu poznati; vidi `TODO` u `workers/collector/src/collect.ts`.
- XML primjere prije commita ručno pregledati i umanjiti; `.gitignore` propušta `*.xml` samo u `fixtures/`.
