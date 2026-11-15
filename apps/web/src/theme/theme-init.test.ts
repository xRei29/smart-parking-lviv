import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { THEME_COLORS, THEME_STORAGE_KEY, readStoredMode, resolveTheme } from "./theme";

/**
 * index.html sets the theme in a small inline script before the first paint. That copy of the
 * rules must not drift away from theme.ts, so the test runs the real script against stubs.
 */
const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const script = /<script id="theme-init">([\s\S]*?)<\/script>/.exec(html)?.[1];

function runInlineScript(options: { stored?: string | "throw" | null; systemDark: boolean }) {
  const attributes = new Map<string, string>();
  const meta = { content: "", setAttribute: (_: string, v: string) => void (meta.content = v) };
  const window = {
    localStorage: {
      getItem: (key: string) => {
        if (options.stored === "throw") throw new Error("blocked");
        return key === THEME_STORAGE_KEY ? (options.stored ?? null) : null;
      },
    },
    matchMedia: () => ({ matches: options.systemDark }),
  };
  const document = {
    documentElement: { setAttribute: (n: string, v: string) => void attributes.set(n, v) },
    querySelector: () => meta,
  };
  new Function("window", "document", script!)(window, document);
  return { attributes, themeColor: meta.content };
}

describe("the inline theme script of index.html", () => {
  it("exists", () => {
    expect(script).toBeTruthy();
  });

  it("agrees with theme.ts for every saved choice and device setting", () => {
    for (const stored of ["light", "dark", null, "purple"] as const) {
      for (const systemDark of [true, false]) {
        const { attributes, themeColor } = runInlineScript({ stored, systemDark });
        const mode = readStoredMode({ getItem: () => stored });
        const resolved = resolveTheme(mode, systemDark);
        const label = `${stored} / ${systemDark ? "dark device" : "light device"}`;
        expect(attributes.get("data-theme"), label).toBe(resolved);
        expect(attributes.get("data-theme-mode"), label).toBe(mode);
        expect(themeColor, label).toBe(THEME_COLORS[resolved]);
      }
    }
  });

  it("follows the device when storage is blocked", () => {
    expect(
      runInlineScript({ stored: "throw", systemDark: true }).attributes.get("data-theme"),
    ).toBe("dark");
    expect(
      runInlineScript({ stored: "throw", systemDark: false }).attributes.get("data-theme-mode"),
    ).toBe("system");
  });
});
