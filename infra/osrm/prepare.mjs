// Prepares OSM routing data for Lviv:
//   1. downloads the Ukraine extract from Geofabrik (~0.9 GB, resumable);
//   2. crops it to the Lviv bounding box (+ ~3 km margin) with osmium;
//   3. builds OSRM (MLD) graphs for the "foot" and "car" profiles.
//
// Usage: pnpm osrm:prepare          (skips steps whose output already exists)
//        pnpm osrm:prepare --force  (redo everything except the download)
//
// Everything is written to infra/osrm/data/ which is git-ignored.
import { spawn } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { copyFile, mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "data");
const FORCE = process.argv.includes("--force");

const SOURCE_URL = "https://download.geofabrik.de/europe/ukraine-latest.osm.pbf";
const SOURCE_FILE = "ukraine-latest.osm.pbf";
const CROPPED_FILE = "lviv.osm.pbf";

// Lviv city limits plus a ~3 km margin (1 deg lat ~ 111 km, 1 deg lon ~ 71 km at this latitude).
// Format for osmium: minLon,minLat,maxLon,maxLat. Checked later against the demo cluster streets.
const BBOX = "23.83,49.73,24.19,49.94";

// Keep in sync with infra/docker-compose.yml.
const OSMIUM_IMAGE = "iboates/osmium:1.19.0";
const OSRM_IMAGE = "osrm/osrm-backend:v5.25.0";
const PROFILES = ["foot", "car"];

function log(message) {
  console.log(`[osrm:prepare] ${message}`);
}

/** Runs a command and resolves when it exits with code 0. */
function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}`)),
    );
  });
}

/** Runs a command inside a one-off container with `dir` mounted at /data. */
function docker(image, dir, args) {
  return run("docker", ["run", "--rm", "-v", `${dir}:/data`, image, ...args]);
}

async function fileSize(file) {
  try {
    return (await stat(file)).size;
  } catch {
    return 0;
  }
}

/** Downloads `url` to `target`; resumes a partial `.part` file if one exists. */
async function download(url, target) {
  if ((await fileSize(target)) > 0) {
    log(`download skipped, ${path.basename(target)} already exists`);
    return;
  }
  const partial = `${target}.part`;
  const have = await fileSize(partial);
  log(`downloading ${url}${have ? ` (resuming from ${(have / 1e6).toFixed(0)} MB)` : ""}`);

  const response = await fetch(url, { headers: have ? { Range: `bytes=${have}-` } : {} });
  if (response.status === 416) {
    // The partial file is already complete.
    await rename(partial, target);
    return;
  }
  if (!response.ok || !response.body) {
    throw new Error(`Download failed: HTTP ${response.status}`);
  }
  const resumed = response.status === 206;
  const total = Number(response.headers.get("content-length") ?? 0) + (resumed ? have : 0);

  let received = resumed ? have : 0;
  let lastPercent = -1;
  const body = Readable.fromWeb(response.body);
  body.on("data", (chunk) => {
    received += chunk.length;
    const percent = total ? Math.floor((received / total) * 10) * 10 : -1;
    if (percent !== lastPercent) {
      lastPercent = percent;
      log(`  ${percent >= 0 ? `${percent}%` : `${(received / 1e6).toFixed(0)} MB`}`);
    }
  });
  await pipeline(body, createWriteStream(partial, { flags: resumed ? "a" : "w" }));
  await rename(partial, target);
}

async function crop() {
  const cropped = path.join(DATA_DIR, CROPPED_FILE);
  if (!FORCE && (await fileSize(cropped)) > 0) {
    log(`crop skipped, ${CROPPED_FILE} already exists`);
    return;
  }
  log(`cropping to bbox ${BBOX}`);
  await docker(OSMIUM_IMAGE, DATA_DIR, [
    "extract",
    "--bbox",
    BBOX,
    "--strategy",
    "complete_ways",
    "--overwrite",
    "-o",
    `/data/${CROPPED_FILE}`,
    `/data/${SOURCE_FILE}`,
  ]);
  log(`cropped file: ${((await fileSize(cropped)) / 1e6).toFixed(1)} MB`);
}

async function buildGraph(profile) {
  const dir = path.join(DATA_DIR, profile);
  const finalFile = path.join(dir, "lviv.osrm.mldgr");
  if (!FORCE && existsSync(finalFile)) {
    log(`${profile} graph skipped, already built`);
    return;
  }
  log(`building ${profile} graph`);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await copyFile(path.join(DATA_DIR, CROPPED_FILE), path.join(dir, CROPPED_FILE));

  const input = `/data/${CROPPED_FILE}`;
  const graph = "/data/lviv.osrm";
  await docker(OSRM_IMAGE, dir, ["osrm-extract", "-p", `/opt/${profile}.lua`, input]);
  await docker(OSRM_IMAGE, dir, ["osrm-partition", graph]);
  await docker(OSRM_IMAGE, dir, ["osrm-customize", graph]);
  // The copied PBF is not needed after extraction.
  await rm(path.join(dir, CROPPED_FILE), { force: true });
}

await mkdir(DATA_DIR, { recursive: true });
await download(SOURCE_URL, path.join(DATA_DIR, SOURCE_FILE));
await crop();
for (const profile of PROFILES) {
  await buildGraph(profile);
}
log("done");
