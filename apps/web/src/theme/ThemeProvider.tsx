import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  THEME_COLORS,
  applyTheme,
  readStoredMode,
  resolveTheme,
  storeMode,
  type ResolvedTheme,
  type ThemeMode,
} from "./theme";

interface ThemeState {
  /** What the user chose: light, dark or system. */
  mode: ThemeMode;
  /** What is shown right now: light or dark. */
  resolved: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

const ThemeContext = createContext<ThemeState | null>(null);

/** Storage can be missing or blocked; the pure helpers handle that. */
const browserStorage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/**
 * Holds the theme. The first paint is already right because index.html sets `data-theme` before
 * the page is drawn; this provider takes over from there: it saves the choice, follows the device
 * live while the choice is "system", and keeps the browser bar color in step.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(() => readStoredMode(browserStorage()));
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(DARK_QUERY).matches);

  useEffect(() => {
    const query = window.matchMedia(DARK_QUERY);
    const onChange = () => setSystemDark(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const resolved = resolveTheme(mode, systemDark);

  useEffect(() => {
    applyTheme(document.documentElement, mode, resolved);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", THEME_COLORS[resolved]);
  }, [mode, resolved]);

  const setMode = useCallback((next: ThemeMode) => {
    storeMode(next, browserStorage());
    setModeState(next);
  }, []);

  const value = useMemo(() => ({ mode, resolved, setMode }), [mode, resolved, setMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeState {
  const state = useContext(ThemeContext);
  if (!state) throw new Error("useTheme must be used inside <ThemeProvider>");
  return state;
}
