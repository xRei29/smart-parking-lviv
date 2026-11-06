import { useTranslation } from "react-i18next";
import type { Destination } from "./destination";

interface Props {
  destination: Destination | null;
  picking: boolean;
  onTogglePicking: () => void;
  onReset: () => void;
}

/** Shows the chosen destination and the "pick on the map" button. Nothing is chosen for the user. */
export function DestinationPanel({ destination, picking, onTogglePicking, onReset }: Props) {
  const { t } = useTranslation();

  return (
    <section aria-labelledby="destination-title" className="mt-2">
      <h2 id="destination-title" className="mb-1 text-sm font-semibold">
        {t("destination.title")}
      </h2>
      {destination ? (
        <p className="mb-2 text-sm font-medium">
          {destination.label}
          <span className="block text-xs font-normal text-ink-muted">
            {t("destination.dragHint")}
          </span>
        </p>
      ) : (
        <p className="mb-2 text-sm text-ink-muted">{t("destination.none")}</p>
      )}
      {picking && (
        <p
          role="status"
          className="mb-2 rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text"
        >
          {t("destination.picking")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onTogglePicking}
          aria-pressed={picking}
          className={`rounded-card border px-4 text-sm font-medium ${
            picking ? "border-accent bg-accent text-surface" : "border-line"
          }`}
        >
          {picking ? t("destination.cancel") : t("destination.pick")}
        </button>
        {destination && (
          <button
            type="button"
            onClick={onReset}
            className="rounded-card border border-line px-4 text-sm"
          >
            {t("destination.reset")}
          </button>
        )}
      </div>
    </section>
  );
}
