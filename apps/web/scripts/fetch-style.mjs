// One-off download of the OpenFreeMap "liberty" map style and its icon sprites, so the app
// does not depend on those files at runtime. Vector tiles and fonts still come from
// tiles.openfreemap.org (a free public service, no key needed).
//
//   pnpm map:fetch-style
//
// Writes apps/web/public/map/style.json and public/map/sprites/ofm*.{json,png} (committed).
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/map");
const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const USER_AGENT = "smart-parking-coursework/0.1 (student project; one-off style snapshot)";

async function get(url) {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

const style = await (await get(STYLE_URL)).json();
const spriteBase = style.sprite;
if (typeof spriteBase !== "string") throw new Error("The style has no sprite URL.");

await mkdir(path.join(OUT, "sprites"), { recursive: true });

// The sprite path is turned into an absolute URL at runtime (see src/map/mapStyle.ts).
style.sprite = "__SPRITE__";
await writeFile(path.join(OUT, "style.json"), `${JSON.stringify(style, null, 1)}\n`);

for (const suffix of ["", "@2x"]) {
  const json = await (await get(`${spriteBase}${suffix}.json`)).text();
  await writeFile(path.join(OUT, "sprites", `ofm${suffix}.json`), json);
  const png = Buffer.from(await (await get(`${spriteBase}${suffix}.png`)).arrayBuffer());
  await writeFile(path.join(OUT, "sprites", `ofm${suffix}.png`), png);
}

console.log(`Saved style and sprites to ${OUT}`);
