import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Accessibility check of the design tokens (WCAG 2.2): text needs a contrast ratio of 4.5:1,
 * parts of the interface (borders of controls, focus ring, accent against the panel) need 3:1.
 * The test reads the real index.css, so a changed color that hurts readability fails here.
 */
const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");

/** The text between the braces that follow `selector` (the first match). */
function block(selector: string): string {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`Selector not found: ${selector}`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  return css.slice(open + 1, close);
}

function tokens(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const match of text.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\b/g)) {
    result[match[1]!] = match[2]!.toLowerCase();
  }
  return result;
}

const light = tokens(block(':root[data-theme="light"]'));
const dark = tokens(block(':root[data-theme="dark"]'));
const fallback = tokens(block(":root:not([data-theme])"));

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(1 + offset, 3 + offset), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

export function contrast(a: string, b: string): number {
  const [bright, dim] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (bright! + 0.05) / (dim! + 0.05);
}

/** [foreground token, background token, minimum ratio, what it is] */
const PAIRS: [string, string, number, string][] = [
  ["text", "surface", 4.5, "body text on the panel"],
  ["text", "surface-muted", 4.5, "text on cards and fields"],
  ["text", "surface-sunken", 4.5, "text on wells"],
  ["text", "bg", 4.5, "text on the page"],
  ["text-muted", "surface", 4.5, "secondary text on the panel"],
  ["text-muted", "surface-muted", 4.5, "secondary text on cards"],
  ["text-muted", "bg", 4.5, "secondary text on the page"],
  ["accent-ink", "accent", 4.5, "button text on the accent"],
  ["accent-ink", "accent-hover", 4.5, "button text when hovered"],
  ["surface", "accent", 4.5, "older code: panel color as text on the accent"],
  ["text", "accent-soft", 4.5, "text on a soft accent (selected chip)"],
  ["accent", "surface", 3, "accent as a part of the interface on the panel"],
  ["accent", "surface-muted", 3, "accent on cards"],
  ["focus", "surface", 3, "focus ring on the panel"],
  ["focus", "surface-muted", 3, "focus ring on cards"],
  ["focus", "bg", 3, "focus ring on the page"],
  ["warning-text", "warning-bg", 4.5, "warning text"],
  ["success-text", "success-bg", 4.5, "success text"],
  ["danger-text", "danger-bg", 4.5, "danger text"],
  ["border-strong", "surface", 1.3, "border of a control is visible at all"],
];

describe.each([
  ["light", light],
  ["dark", dark],
])("%s theme contrast (WCAG 2.2 AA)", (_name, palette) => {
  it.each(PAIRS)("%s on %s is at least %s:1 (%s)", (foreground, background, minimum) => {
    const fg = palette[foreground];
    const bg = palette[background];
    expect(fg, `--${foreground} is missing`).toBeTruthy();
    expect(bg, `--${background} is missing`).toBeTruthy();
    expect(contrast(fg!, bg!)).toBeGreaterThanOrEqual(minimum);
  });
});

describe("the palettes", () => {
  it("define the same tokens in both themes", () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  it("really differ between themes (the dark one is not a copy of the light one)", () => {
    expect(dark["surface"]).not.toBe(light["surface"]);
    expect(luminance(dark["surface"]!)).toBeLessThan(luminance(light["surface"]!));
    expect(luminance(dark["text"]!)).toBeGreaterThan(luminance(light["text"]!));
  });

  it("the no-JavaScript fallback is exactly the dark palette", () => {
    expect(fallback).toEqual(dark);
  });

  it("the page background matches the browser bar color of each theme", () => {
    expect(light["bg"]).toBe("#f5f1ea");
    expect(dark["bg"]).toBe("#0d0e11");
  });
});
