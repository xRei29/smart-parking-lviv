import { describe, expect, it } from "vitest";
import {
  THEME_COLORS,
  THEME_STORAGE_KEY,
  applyTheme,
  currentTheme,
  parseMode,
  readStoredMode,
  resolveTheme,
  storeMode,
} from "./theme";

/** A tiny in-memory localStorage. */
function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    data,
  };
}

describe("parseMode", () => {
  it("accepts light and dark; everything else is system", () => {
    expect(parseMode("light")).toBe("light");
    expect(parseMode("dark")).toBe("dark");
    for (const value of ["system", "", "DARK", "blue", null, undefined, 1]) {
      expect(parseMode(value), String(value)).toBe("system");
    }
  });
});

describe("resolveTheme", () => {
  it("system follows the device, the others are fixed", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

describe("saved choice", () => {
  it("is written and read back; system removes the key", () => {
    const storage = memoryStorage();
    storeMode("dark", storage);
    expect(storage.data.get(THEME_STORAGE_KEY)).toBe("dark");
    expect(readStoredMode(storage)).toBe("dark");
    storeMode("system", storage);
    expect(storage.data.has(THEME_STORAGE_KEY)).toBe(false);
    expect(readStoredMode(storage)).toBe("system");
  });

  it("an old or damaged value means system", () => {
    expect(readStoredMode(memoryStorage({ [THEME_STORAGE_KEY]: "purple" }))).toBe("system");
  });

  it("blocked storage never throws", () => {
    const blocked = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(readStoredMode(blocked)).toBe("system");
    expect(() => storeMode("dark", blocked)).not.toThrow();
    expect(readStoredMode(null)).toBe("system");
    expect(() => storeMode("light", undefined)).not.toThrow();
  });
});

describe("the page", () => {
  it("applyTheme sets both attributes and currentTheme reads the resolved one", () => {
    const attributes = new Map<string, string>();
    const root = {
      setAttribute: (name: string, value: string) => void attributes.set(name, value),
      getAttribute: (name: string) => attributes.get(name) ?? null,
    };
    applyTheme(root, "system", "dark");
    expect(attributes.get("data-theme")).toBe("dark");
    expect(attributes.get("data-theme-mode")).toBe("system");
    expect(currentTheme(root)).toBe("dark");
    applyTheme(root, "light", "light");
    expect(currentTheme(root)).toBe("light");
  });

  it("an unknown or missing attribute counts as light", () => {
    expect(currentTheme({ getAttribute: () => null })).toBe("light");
    expect(currentTheme({ getAttribute: () => "sepia" })).toBe("light");
  });

  it("has a browser bar color for each theme", () => {
    expect(THEME_COLORS.light).toMatch(/^#[0-9a-f]{6}$/);
    expect(THEME_COLORS.dark).toMatch(/^#[0-9a-f]{6}$/);
    expect(THEME_COLORS.light).not.toBe(THEME_COLORS.dark);
  });
});
