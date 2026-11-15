// Light / dark / system theme as plain functions (no React), so they can be tested without a
// browser. The same rules are written in plain JavaScript in the `<script id="theme-init">` of
// index.html, which runs before the first paint; `theme-init.test.ts` keeps the two in step.

export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "sp-theme";

/** Color of the browser bar (the `theme-color` meta tag) for each theme. */
export const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: "#f5f1ea",
  dark: "#0d0e11",
};

/** The saved value, or "system" for anything else (a missing, old or damaged value). */
export function parseMode(value: unknown): ThemeMode {
  return value === "light" || value === "dark" ? value : "system";
}

/** "System" follows the device; the other two are fixed. */
export function resolveTheme(mode: ThemeMode, systemPrefersDark: boolean): ResolvedTheme {
  if (mode === "system") return systemPrefersDark ? "dark" : "light";
  return mode;
}

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem" | "removeItem">;

/** Reads the saved choice. Storage can be blocked (private window), so any error means "system". */
export function readStoredMode(storage: ReadableStorage | null | undefined): ThemeMode {
  try {
    return parseMode(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

/** Saves the choice; "system" is the default, so it removes the key. Errors are ignored. */
export function storeMode(mode: ThemeMode, storage: WritableStorage | null | undefined): void {
  try {
    if (mode === "system") storage?.removeItem(THEME_STORAGE_KEY);
    else storage?.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // the choice then lasts until the page is closed
  }
}

interface ThemeRoot {
  setAttribute(name: string, value: string): void;
}

/** Puts the theme on the `<html>` element: CSS and the map read it from there. */
export function applyTheme(root: ThemeRoot, mode: ThemeMode, resolved: ResolvedTheme): void {
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-theme-mode", mode);
}

/** The resolved theme as the page itself reports it (set by the inline script). */
export function currentTheme(root: { getAttribute(name: string): string | null }): ResolvedTheme {
  return root.getAttribute("data-theme") === "dark" ? "dark" : "light";
}
