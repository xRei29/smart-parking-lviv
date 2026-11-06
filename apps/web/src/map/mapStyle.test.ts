import type { StyleSpecification } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import { SPRITE_PLACEHOLDER, withLocalSprite } from "./mapStyle";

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
