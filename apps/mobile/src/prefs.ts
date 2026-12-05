import * as SecureStore from "expo-secure-store";
import { Appearance } from "react-native";
import type { ColorMode } from "@smart-parking/shared";
import i18n from "./i18n";
import { loadServerUrl, preferWorkingServer } from "./serverUrl";

export type ThemeChoice = "system" | "light" | "dark";
const KEY = "prefs";

interface Prefs {
  theme: ThemeChoice;
  lang: "uk" | "en";
  /** How the map colors the sites: by zone or by occupancy. */
  colorMode: ColorMode;
}

/** The theme the user picked (read at start), for the buttons in the profile. */
let themeChoice: ThemeChoice = "system";

export function getThemeChoice(): ThemeChoice {
  return themeChoice;
}

/** The map coloring the user picked last time (read at start). */
let colorModeChoice: ColorMode = "zone";

export function getColorModeChoice(): ColorMode {
  return colorModeChoice;
}

/** Applies the saved theme and language at start (a missing or broken value changes nothing). */
export async function loadPrefs(): Promise<void> {
  await loadServerUrl();
  await preferWorkingServer(); // while the splash screen is still up
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return;
    const prefs = JSON.parse(raw) as Partial<Prefs>;
    if (prefs.theme) {
      themeChoice = prefs.theme;
      Appearance.setColorScheme(prefs.theme === "system" ? "unspecified" : prefs.theme);
    }
    if (prefs.lang) await i18n.changeLanguage(prefs.lang);
    if (prefs.colorMode === "zone" || prefs.colorMode === "occupancy") {
      colorModeChoice = prefs.colorMode;
    }
  } catch {
    // keep the defaults
  }
}

/** Saves a change of theme, language or map coloring and applies it. */
export async function savePrefs(change: Partial<Prefs>): Promise<void> {
  if (change.theme) {
    themeChoice = change.theme;
    Appearance.setColorScheme(change.theme === "system" ? "unspecified" : change.theme);
  }
  if (change.lang) await i18n.changeLanguage(change.lang);
  if (change.colorMode) colorModeChoice = change.colorMode;
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    const old = raw ? (JSON.parse(raw) as Partial<Prefs>) : {};
    await SecureStore.setItemAsync(KEY, JSON.stringify({ ...old, ...change }));
  } catch {
    // the choice still works until the app is closed
  }
}
