// One-off download of an OpenFreeMap map style and its icon sprites, so the app does not depend
// on those files at runtime. Vector tiles and fonts still come from tiles.openfreemap.org
// (a free public service, no key needed).
//
//   pnpm map:fetch-style             the light style "liberty" -> public/map/style.json (+ sprites)
//   pnpm map:fetch-style fiord       the dark theme (slate blue) -> public/map/style-fiord.json
//   pnpm map:fetch-style dark        an almost black style       -> public/map/style-dark.json
//                                    (not used by the app: streets are hard to read on it)
//
// All OpenFreeMap styles use the same icon sprite, so the sprites are saved once
// (public/map/sprites/ofm*.{json,png}); the script refuses a style that would need another one.
// Everything written here is committed.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/map");
const BASE = "https://tiles.openfreemap.org/styles";
const USER_AGENT = "smart-parking-coursework/0.1 (student project; one-off style snapshot)";

/** Style name -> file in public/map. */
const FILES = { liberty: "style.json", dark: "style-dark.json", fiord: "style-fiord.json" };

const name = process.argv[2] ?? "liberty";
if (!(name in FILES)) {
  console.error(`Unknown style "${name}". Use one of: ${Object.keys(FILES).join(", ")}.`);
  process.exit(1);
}

async function get(url) {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

const style = await (await get(`${BASE}/${name}`)).json();
const spriteBase = style.sprite;
if (typeof spriteBase !== "string") throw new Error("The style has no sprite URL.");

await mkdir(path.join(OUT, "sprites"), { recursive: true });

if (name === "liberty") {
  for (const suffix of ["", "@2x"]) {
    const json = await (await get(`${spriteBase}${suffix}.json`)).text();
    await writeFile(path.join(OUT, "sprites", `ofm${suffix}.json`), json);
    const png = Buffer.from(await (await get(`${spriteBase}${suffix}.png`)).arrayBuffer());
    await writeFile(path.join(OUT, "sprites", `ofm${suffix}.png`), png);
  }
} else {
  // The saved sprites belong to "liberty": the other style must point at the same one.
  const liberty = await (await get(`${BASE}/liberty`)).json();
  if (liberty.sprite !== spriteBase) {
    throw new Error(
      `"${name}" uses the sprite ${spriteBase}, but the saved sprites are ${liberty.sprite}.`,
    );
  }
}

// The sprite path is turned into an absolute URL at runtime (see src/map/mapStyle.ts).
style.sprite = "__SPRITE__";
await writeFile(path.join(OUT, FILES[name]), `${JSON.stringify(style, null, 1)}\n`);

console.log(`Saved the "${name}" style to ${path.join(OUT, FILES[name])}`);
