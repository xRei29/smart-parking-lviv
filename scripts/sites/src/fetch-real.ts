// One-off, manual download of the official parking lot catalog.
//
//   pnpm sites:fetch-real
//
// Writes data/real/lots.snapshot.json (committed). After that the rest of the project
// (importer, seeder, API, map) works from the snapshot and never calls parking.lviv.ua.
// Payment links are dropped: they are not needed and not ours to redistribute.
//
// If the request is blocked, save the response of https://parking.lviv.ua/api/lots to
// data/import/lots.raw.json (open the URL in a browser, Ctrl+S) and run this script again.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { LOTS_URL, RAW_FILE, SNAPSHOT_FILE } from "./paths.js";

const USER_AGENT = "smart-parking-coursework/0.1 (student project; one-off data snapshot)";

async function loadResponse(): Promise<{ body: unknown; origin: string }> {
  try {
    const response = await fetch(LOTS_URL, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { body: await response.json(), origin: LOTS_URL };
  } catch (error) {
    if (!existsSync(RAW_FILE)) {
      throw new Error(
        `Download failed (${String(error)}) and ${RAW_FILE} does not exist.\n` +
          `Open ${LOTS_URL} in a browser, save it as data/import/lots.raw.json and rerun.`,
        { cause: error },
      );
    }
    console.warn(`Download failed (${String(error)}); using ${RAW_FILE}`);
    return {
      body: JSON.parse(await readFile(RAW_FILE, "utf8")),
      origin: `${LOTS_URL} (saved manually)`,
    };
  }
}

/** Removes payment links (anywhere in the tree). */
function stripPayment(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripPayment);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => key !== "paymentUrl" && key !== "paymentUrls")
        .map(([key, v]) => [key, stripPayment(v)]),
    );
  }
  return value;
}

const { body, origin } = await loadResponse();
const catalog = stripPayment(body) as { lots?: unknown[] };
if (!Array.isArray(catalog.lots) || catalog.lots.length === 0) {
  throw new Error("Unexpected response: no `lots` array.");
}

const snapshot = {
  _snapshot: {
    sourceUrl: origin,
    fetchedAt: new Date().toISOString(),
    lots: catalog.lots.length,
    note: "© ЛКП «Львівавтодор», parking.lviv.ua. Payment links removed. Used in a coursework project.",
  },
  ...catalog,
};

await mkdir(path.dirname(SNAPSHOT_FILE), { recursive: true });
await writeFile(SNAPSHOT_FILE, `${JSON.stringify(snapshot, null, 1)}\n`);
console.log(`Saved ${catalog.lots.length} lots to ${SNAPSHOT_FILE}`);
