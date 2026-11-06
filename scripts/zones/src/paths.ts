import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = path.resolve(here, "../../..");
/** Git-ignored folder with the downloaded and cropped OSM data (see infra/osrm/prepare.mjs). */
export const OSRM_DATA_DIR = path.join(REPO_ROOT, "infra/osrm/data");
/** Git-ignored folder for intermediate OSM extracts used by the zone generator. */
export const OSM_DIR = path.join(OSRM_DATA_DIR, "osm");

export const CROPPED_PBF = path.join(OSRM_DATA_DIR, "lviv.osm.pbf");
export const FILTERED_PBF = path.join(OSM_DIR, "filtered.osm.pbf");
export const FEATURES_FILE = path.join(OSM_DIR, "features.geojsonseq");
export const BOUNDS_FILE = path.join(OSM_DIR, "bounds.geojson");

export const ZONES_FILE = path.join(REPO_ROOT, "data/generated/sites.geojson");
export const EXCLUSIONS_FILE = path.join(REPO_ROOT, "data/generated/exclusions.geojson");
export const REPORT_FILE = path.join(REPO_ROOT, "docs/generated-sites-report.md");
export const COVERAGE_FILE = path.join(REPO_ROOT, "docs/generated-sites-coverage.geojson");
