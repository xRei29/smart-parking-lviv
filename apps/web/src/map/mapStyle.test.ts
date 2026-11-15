import type { StyleSpecification } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import { STYLE_FILES, SPRITE_PLACEHOLDER, withLocalSprite } from "./mapStyle";

const base = { version: 8, sources: {}, layers: [] } as StyleSpecification;

describe("withLocalSprite", () => {
  it("turns the placeholder into an absolute local sprite URL", () => {
    const style = withLocalSprite({ ...base, sprite: SPRITE_PLACEHOLDER }, "http://localhost:5173");
    expect(style.sprite).toBe("http://localhost:5173/map/sprites/ofm");
  });

  it("leaves a style with a real sprite URL unchanged", () => {
    const style = { ...base, sprite: "https://example.com/sprite" };
    expect(withLocalSprite(style, "http://localhost:5173")).toBe(style);
  });
});

describe("the base map of each theme", () => {
  it("has a style file for light and for dark, and they are different files", () => {
    expect(STYLE_FILES.light).toBe("/map/style.json");
    expect(STYLE_FILES.dark).toBe("/map/style-fiord.json");
    expect(STYLE_FILES.light).not.toBe(STYLE_FILES.dark);
  });

  it("both files are saved in the repository and use the shared sprite placeholder", async () => {
    const { readFileSync } = await import("node:fs");
    for (const file of Object.values(STYLE_FILES)) {
      const style = JSON.parse(
        readFileSync(new URL(`../../public${file}`, import.meta.url), "utf8"),
      ) as StyleSpecification;
      expect(style.sprite, file).toBe(SPRITE_PLACEHOLDER);
      expect(style.layers.length, file).toBeGreaterThan(20);
    }
  });

  it("the dark base map is really dark (a slate blue, not a light map)", async () => {
    const { readFileSync } = await import("node:fs");
    const dark = JSON.parse(
      readFileSync(new URL("../../public/map/style-fiord.json", import.meta.url), "utf8"),
    ) as StyleSpecification;
    const background = dark.layers.find((layer) => layer.type === "background");
    const color = String((background?.paint as Record<string, unknown>)?.["background-color"]);
    // the style writes it as "#45516E" or as "rgb(12,12,12)"
    const channels = color.startsWith("#")
      ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
      : (color.match(/\d+/g)?.map(Number) ?? [255, 255, 255]);
    expect(Math.max(...channels.slice(0, 3))).toBeLessThan(130);
  });
});
