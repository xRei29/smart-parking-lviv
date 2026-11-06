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

/** Cropped Lviv OSM file prepared by `pnpm osrm:prepare` (git-ignored). */
export const OSRM_DATA_DIR = path.join(REPO_ROOT, "infra/osrm/data");
export const CROPPED_PBF = path.join(OSRM_DATA_DIR, "lviv.osm.pbf");
/** Road network export made by `pnpm zones:extract` (git-ignored); used for exclusions. */
export const ROADS_FILE = path.join(OSRM_DATA_DIR, "osm/features.geojsonseq");

export const OSM_OUT_DIR = path.join(REPO_ROOT, "data/osm");
/** Raw parking objects exported with osmium (git-ignored). */
export const PARKING_RAW_FILE = path.join(OSM_OUT_DIR, "parking.raw.geojson");
/** Our processed OSM parking sites (committed). */
export const PARKING_SITES_FILE = path.join(OSM_OUT_DIR, "parking.sites.geojson");
export const PARKING_EXCLUSIONS_FILE = path.join(OSM_OUT_DIR, "parking.exclusions.geojson");
export const PARKING_REPORT_FILE = path.join(REPO_ROOT, "docs/osm-parking-report.md");
