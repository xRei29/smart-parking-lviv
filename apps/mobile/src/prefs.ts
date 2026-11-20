import * as SecureStore from "expo-secure-store";
import { Appearance } from "react-native";
import i18n from "./i18n";

export type ThemeChoice = "system" | "light" | "dark";
const KEY = "prefs";

interface Prefs {
  theme: ThemeChoice;
  lang: "uk" | "en";
}

/** The theme the user picked (read at start), for the buttons in the profile. */
let themeChoice: ThemeChoice = "system";

export function getThemeChoice(): ThemeChoice {
  return themeChoice;
}

/** Applies the saved theme and language at start (a missing or broken value changes nothing). */
export async function loadPrefs(): Promise<void> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return;
    const prefs = JSON.parse(raw) as Partial<Prefs>;
    if (prefs.theme) {
      themeChoice = prefs.theme;
      Appearance.setColorScheme(prefs.theme === "system" ? "unspecified" : prefs.theme);
    }
    if (prefs.lang) await i18n.changeLanguage(prefs.lang);
  } catch {
    // keep the defaults
  }
}

/** Saves a change of theme or language and applies it. */
export async function savePrefs(change: Partial<Prefs>): Promise<void> {
  if (change.theme) {
    themeChoice = change.theme;
    Appearance.setColorScheme(change.theme === "system" ? "unspecified" : change.theme);
  }
  if (change.lang) await i18n.changeLanguage(change.lang);
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    const old = raw ? (JSON.parse(raw) as Partial<Prefs>) : {};
    await SecureStore.setItemAsync(KEY, JSON.stringify({ ...old, ...change }));
  } catch {
    // the choice still works until the app is closed
  }
}
