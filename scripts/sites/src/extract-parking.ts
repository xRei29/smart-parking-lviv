// Extracts parking objects from the cropped Lviv OSM file with osmium (Docker).
//
//   pnpm sites:extract
//
// Output: data/osm/parking.raw.geojson (git-ignored)
//   - amenity=parking (nodes, ways, relations): surface, multi-storey, underground, street_side...
//   - ways with parking:left|right|both and parking:lane:left|right|both (street parking)
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { CROPPED_PBF, OSM_OUT_DIR, OSRM_DATA_DIR } from "./paths.js";

// Keep in sync with infra/osrm/prepare.mjs.
const OSMIUM_IMAGE = "iboates/osmium:1.19.0";

function osmium(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      [
        "run",
        "--rm",
        "-v",
        `${OSRM_DATA_DIR}:/in:ro`,
        "-v",
        `${OSM_OUT_DIR}:/out`,
        OSMIUM_IMAGE,
        ...args,
      ],
      { stdio: "inherit" },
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
await mkdir(OSM_OUT_DIR, { recursive: true });

console.log("Filtering parking objects...");
await osmium([
  "tags-filter",
  "/in/lviv.osm.pbf",
  "nwr/amenity=parking",
  "w/parking:left",
  "w/parking:right",
  "w/parking:both",
  "w/parking:lane:left",
  "w/parking:lane:right",
  "w/parking:lane:both",
  "-o",
  "/out/parking.osm.pbf",
  "--overwrite",
]);

console.log("Exporting to GeoJSON...");
await osmium([
  "export",
  "/out/parking.osm.pbf",
  "-f",
  "geojson",
  "--add-unique-id=type_id",
  "-o",
  "/out/parking.raw.geojson",
  "--overwrite",
]);

console.log("Done: data/osm/parking.raw.geojson");
