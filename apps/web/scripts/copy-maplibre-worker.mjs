// MapLibre 6 runs its tile parsing in a separate module worker; serve that file next to the app.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve("maplibre-gl/package.json"));
mkdirSync("public/maplibre", { recursive: true });
copyFileSync(join(dist, "dist/maplibre-gl-worker.mjs"), "public/maplibre/maplibre-gl-worker.mjs");
