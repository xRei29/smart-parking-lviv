import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "./locales/en";
import { uk } from "./locales/uk";

export type Language = "uk" | "en";
export const LANGUAGES: Language[] = ["uk", "en"];
const STORAGE_KEY = "sp-lang";

/** The saved choice; Ukrainian unless the person chose English (the device language is not used). */
export function readLanguage(): Language {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "uk";
  } catch {
    return "uk";
  }
}

// Resources are bundled, so initialization is synchronous and `t` works right after the import.
void i18next.use(initReactI18next).init({
  lng: readLanguage(),
  fallbackLng: "uk",
  resources: { uk: { translation: uk }, en: { translation: en } },
  interpolation: { escapeValue: false }, // React already escapes
  returnNull: false,
});
if (typeof document !== "undefined") document.documentElement.lang = i18next.language;

/** Switches the language of the whole interface and remembers the choice. */
export function setLanguage(language: Language): void {
  void i18next.changeLanguage(language);
  if (typeof document !== "undefined") document.documentElement.lang = language;
  try {
    if (language === "uk") window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // blocked storage: the choice lasts until the page is closed
  }
}

/** Translate outside React components (plain functions). Inside components use useTranslation(). */
export const t = i18next.t.bind(i18next);
export default i18next;
