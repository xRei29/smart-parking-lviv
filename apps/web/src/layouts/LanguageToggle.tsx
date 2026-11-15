import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage, type Language } from "../i18n";

/** UK / EN switch for the whole interface. */
export function LanguageToggle() {
  const { i18n } = useTranslation();
  const current: Language = i18n.language === "en" ? "en" : "uk";

  const other: Language = current === "en" ? "uk" : "en";

  return (
    <>
      {/* a phone: one button that shows the other language */}
      <button
        type="button"
        lang={other}
        aria-label={other === "en" ? "English" : "Українська"}
        onClick={() => setLanguage(other)}
        className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface-muted text-xs font-bold uppercase text-ink sm:hidden"
      >
        {other}
      </button>
      <div
        role="group"
        aria-label="Language"
        className="hidden rounded-full border border-line bg-surface-muted p-0.5 sm:flex"
      >
        {LANGUAGES.map((language) => (
          <button
            key={language}
            type="button"
            lang={language}
            aria-pressed={current === language}
            onClick={() => setLanguage(language)}
            className={`flex h-10 min-w-10 items-center justify-center rounded-full px-2 text-xs font-bold uppercase transition-colors ${
              current === language ? "bg-accent text-accent-ink" : "text-ink-muted hover:text-ink"
            }`}
          >
            {language}
          </button>
        ))}
      </div>
    </>
  );
}
