import { useTranslation } from "react-i18next";
import type { ColorMode } from "./layers";

interface Props {
  value: ColorMode;
  onChange: (mode: ColorMode) => void;
}

const MODES: ColorMode[] = ["zone", "occupancy"];

/** Segmented switch between "color by zone" and "color by occupancy" (radio group, keyboard friendly). */
export function ColorModeToggle({ value, onChange }: Props) {
  const { t } = useTranslation();

  return (
    <fieldset className="mb-2 mt-3">
      <legend className="mb-1 text-sm font-semibold">{t("colorMode.title")}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-card bg-surface-muted p-1">
        {MODES.map((mode) => (
          <label
            key={mode}
            className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-2 text-center text-sm font-medium has-[:checked]:bg-accent has-[:checked]:text-surface has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"
          >
            <input
              type="radio"
              name="color-mode"
              value={mode}
              checked={value === mode}
              onChange={() => onChange(mode)}
              className="sr-only"
            />
            {t(`colorMode.${mode}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
