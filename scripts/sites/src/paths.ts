import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = path.resolve(here, "../../..");

/** Where the official lot catalog is downloaded from (one manual download, see fetch-real.ts). */
export const LOTS_URL = "https://parking.lviv.ua/api/lots";

/** Manually saved copy of the API response (git-ignored); used if the download is blocked. */
export const RAW_FILE = path.join(REPO_ROOT, "data/import/lots.raw.json");
/** Committed snapshot: the app never calls parking.lviv.ua at runtime. */
export const SNAPSHOT_FILE = path.join(REPO_ROOT, "data/real/lots.snapshot.json");
export const REAL_SITES_FILE = path.join(REPO_ROOT, "data/real/sites.real.geojson");
export const REAL_ZONES_FILE = path.join(REPO_ROOT, "data/real/zones.json");
