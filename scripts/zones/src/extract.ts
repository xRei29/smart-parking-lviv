// Step 1 of zone generation: pull the road network out of the cropped Lviv OSM file.
//
//   pnpm zones:extract
//
// Keeps only what the generator needs, then exports it as GeoJSON lines:
//   - every way tagged highway=*  (roads for zones, plus service/pedestrian ways for context)
//   - pedestrian crossing nodes   (highway=crossing)
//   - squares                     (place=square, used to locate the city centre)
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import {
  BOUNDS_FILE,
  CROPPED_PBF,
  FEATURES_FILE,
  FILTERED_PBF,
  OSM_DIR,
  OSRM_DATA_DIR,
} from "./paths.js";

// Keep in sync with infra/osrm/prepare.mjs.
const OSMIUM_IMAGE = "iboates/osmium:1.19.0";

function osmium(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      ["run", "--rm", "-v", `${OSRM_DATA_DIR}:/data`, OSMIUM_IMAGE, ...args],
      {
        stdio: "inherit",
      },
    );
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`osmium exited with code ${code}`)),
    );
  });
}

if (!existsSync(CROPPED_PBF)) {
  throw new Error("infra/osrm/data/lviv.osm.pbf not found. Run `pnpm osrm:prepare` first.");
}

await mkdir(OSM_DIR, { recursive: true });

console.log("Filtering roads, crossings and squares...");
await osmium([
  "tags-filter",
  "/data/lviv.osm.pbf",
  "w/highway",
  "n/highway=crossing",
  "nwr/place=square",
  "-o",
  "/data/osm/filtered.osm.pbf",
  "--overwrite",
]);

console.log("Exporting to GeoJSON lines...");
await osmium([
  "export",
  "/data/osm/filtered.osm.pbf",
  "-f",
  "geojsonseq",
  "--add-unique-id=type_id",
  "-o",
  "/data/osm/features.geojsonseq",
  "--overwrite",
]);

console.log("Extracting the Lviv city boundary...");
await osmium([
  "tags-filter",
  "/data/lviv.osm.pbf",
  "r/boundary=administrative",
  "-o",
  "/data/osm/bounds.osm.pbf",
  "--overwrite",
]);
await osmium([
  "export",
  "/data/osm/bounds.osm.pbf",
  "-f",
  "geojson",
  "--geometry-types=polygon",
  "-o",
  "/data/osm/bounds.geojson",
  "--overwrite",
]);

console.log(`Done: ${FILTERED_PBF}\n      ${FEATURES_FILE}
      ${BOUNDS_FILE}`);
