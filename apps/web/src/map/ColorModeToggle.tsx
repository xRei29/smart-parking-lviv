import { uk } from "../i18n/uk";
import type { ColorMode } from "./layers";

interface Props {
  value: ColorMode;
  onChange: (mode: ColorMode) => void;
}

const OPTIONS: { mode: ColorMode; label: string }[] = [
  { mode: "zone", label: uk.colorMode.zone },
  { mode: "occupancy", label: uk.colorMode.occupancy },
];

/** Segmented switch between "color by zone" and "color by occupancy" (radio group, keyboard friendly). */
export function ColorModeToggle({ value, onChange }: Props) {
  return (
    <fieldset className="mb-3">
      <legend className="mb-1 text-sm font-semibold">{uk.colorMode.title}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-card bg-surface-muted p-1">
        {OPTIONS.map(({ mode, label }) => (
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
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
