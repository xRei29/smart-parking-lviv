import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ThemeMode } from "./theme";
import { useTheme } from "./ThemeProvider";

const OPTIONS: { mode: ThemeMode; icon: LucideIcon; key: string }[] = [
  { mode: "light", icon: Sun, key: "theme.light" },
  { mode: "dark", icon: Moon, key: "theme.dark" },
  { mode: "system", icon: Monitor, key: "theme.system" },
];

/**
 * Light / Dark / System. Three round buttons with icons; the name of each is its accessible
 * label and its tooltip, so the choice does not depend on the icon alone.
 */
export function ThemeToggle() {
  const { t } = useTranslation();
  const { mode, setMode } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label={t("theme.title")}
      className="flex shrink-0 rounded-full border border-line bg-surface-muted p-0.5"
    >
      {OPTIONS.map(({ mode: option, icon: Icon, key }) => {
        const selected = mode === option;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={t(key)}
            title={t(key)}
            onClick={() => setMode(option)}
            className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
              selected ? "bg-accent text-accent-ink" : "text-ink-muted hover:text-ink"
            }`}
          >
            <Icon aria-hidden="true" size={18} strokeWidth={2.2} />
          </button>
        );
      })}
    </div>
  );
}
