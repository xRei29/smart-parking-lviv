import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { uk } from "./locales/uk";

// Resources are bundled, so initialization is synchronous and `t` works right after the import.
void i18next.use(initReactI18next).init({
  lng: "uk",
  fallbackLng: "uk",
  resources: { uk: { translation: uk } },
  interpolation: { escapeValue: false }, // React already escapes
  returnNull: false,
});

/** Translate outside React components (plain functions). Inside components use useTranslation(). */
export const t = i18next.t.bind(i18next);
export default i18next;
