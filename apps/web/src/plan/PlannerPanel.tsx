import { useMutation } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiRequestError, postPlan, type Place, type PlanLabel, type PlanResponse } from "../api";
import { AddressSearch } from "../map/AddressSearch";
import { formatDuration } from "./format";
import { ResultCards } from "./ResultCards";
import {
  DEFAULT_WALK_LIMIT_MIN,
  MAX_WALK_LIMIT_MIN,
  MIN_WALK_LIMIT_MIN,
  clampWalkLimit,
  walkLimitMeters,
} from "./walkLimit";
import {
  arrivalToIso,
  defaultArrivalValue,
  MAX_STOPS,
  toRequestStops,
  type PlannerStop,
} from "./stops";

/** "My minute" presets (UAH per minute), as in the optimizer. */
const PRESETS = [
  { value: 0.5, key: "presetEconomy" },
  { value: 1.5, key: "presetBalanced" },
  { value: 4, key: "presetBusy" },
] as const;

interface Props {
  stops: PlannerStop[];
  picking: boolean;
  onPlace: (place: Place) => void;
  onTogglePicking: () => void;
  onRemove: (id: number) => void;
  onMove: (id: number, delta: -1 | 1) => void;
  onDwell: (id: number, direction: 1 | -1) => void;
  result: PlanResponse | null;
  onResult: (result: PlanResponse | null) => void;
  selectedLabel: PlanLabel | null;
  onSelectLabel: (label: PlanLabel) => void;
}

function errorKey(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 0) return "plan.error.network";
    if (error.status === 429) return "plan.error.rateLimit";
    if (error.code === "outside_service_area") return "plan.error.outside";
  }
  return "plan.error.generic";
}

/** The planner: stops with dwell time, arrival time, "my minute", and the result cards. */
export function PlannerPanel(props: Props) {
  const { stops, picking, result, onResult } = props;
  const { t } = useTranslation();
  const [arrival, setArrival] = useState(() => defaultArrivalValue());
  const [valuePerMin, setValuePerMin] = useState(1.5);
  const [walkLimit, setWalkLimit] = useState(DEFAULT_WALK_LIMIT_MIN);
  const walkId = useId();
  const arrivalId = useId();
  const valueId = useId();
  const resultsRef = useRef<HTMLDivElement>(null);

  const mutation = useMutation({
    mutationFn: postPlan,
    onSuccess: onResult,
  });

  // Bring the results into view (the panel scrolls on phones).
  useEffect(() => {
    if (result) resultsRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [result]);

  const arrivalIso = arrivalToIso(arrival);
  const canSubmit = stops.length > 0 && arrivalIso !== null && !mutation.isPending;

  const submit = () => {
    if (!arrivalIso || stops.length === 0) return;
    onResult(null);
    mutation.mutate({
      stops: toRequestStops(stops),
      arrivalAt: arrivalIso,
      preferences: { valuePerMin, maxWalkMin: walkLimit },
    });
  };

  return (
    <section aria-labelledby="planner-title">
      <h2 id="planner-title" className="mb-1 text-sm font-semibold">
        {t("planner.stopsTitle")}
      </h2>

      {stops.length === 0 ? (
        <p className="mb-2 text-sm text-ink-muted">{t("planner.none")}</p>
      ) : (
        <ol className="mb-2 space-y-2">
          {stops.map((stop, index) => (
            <li key={stop.id} className="rounded-card border border-line p-2">
              <div className="flex items-start gap-2">
                <span
                  aria-hidden="true"
                  className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-surface"
                >
                  {index + 1}
                </span>
                <p className="min-w-0 flex-1 break-words pt-1 text-sm font-medium">{stop.label}</p>
                <div className="flex shrink-0">
                  <IconButton
                    label={t("planner.up", { label: stop.label })}
                    disabled={index === 0}
                    onClick={() => props.onMove(stop.id, -1)}
                  >
                    ↑
                  </IconButton>
                  <IconButton
                    label={t("planner.down", { label: stop.label })}
                    disabled={index === stops.length - 1}
                    onClick={() => props.onMove(stop.id, 1)}
                  >
                    ↓
                  </IconButton>
                  <IconButton
                    label={t("planner.remove", { label: stop.label })}
                    onClick={() => props.onRemove(stop.id)}
                  >
                    ✕
                  </IconButton>
                </div>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-sm">
                <span className="text-ink-muted">{t("planner.dwell")}</span>
                <span className="flex items-center">
                  <IconButton
                    label={t("planner.dwellLess", { label: stop.label })}
                    onClick={() => props.onDwell(stop.id, -1)}
                  >
                    −
                  </IconButton>
                  <output className="w-20 text-center font-semibold" aria-live="polite">
                    {formatDuration(stop.dwellMin)}
                  </output>
                  <IconButton
                    label={t("planner.dwellMore", { label: stop.label })}
                    onClick={() => props.onDwell(stop.id, 1)}
                  >
                    +
                  </IconButton>
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}

      {stops.length >= MAX_STOPS ? (
        <p className="mb-2 text-sm text-ink-muted">{t("planner.limit")}</p>
      ) : (
        <>
          <AddressSearch onPick={props.onPlace} />
          {picking && (
            <p
              role="status"
              className="mt-2 rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text"
            >
              {t("planner.picking")}
            </p>
          )}
          <button
            type="button"
            onClick={props.onTogglePicking}
            aria-pressed={picking}
            className={`mt-2 rounded-card border px-4 text-sm font-medium ${
              picking ? "border-accent bg-accent text-surface" : "border-line"
            }`}
          >
            {picking ? t("planner.cancelPick") : t("planner.pick")}
          </button>
        </>
      )}

      <div className="mt-4">
        <label htmlFor={arrivalId} className="mb-1 block text-sm font-semibold">
          {t("planner.arrival")}
        </label>
        <input
          id={arrivalId}
          type="datetime-local"
          value={arrival}
          onChange={(event) => setArrival(event.target.value)}
          className="min-h-11 w-full rounded-card border border-line bg-surface px-3 text-base text-ink"
        />
      </div>

      <div className="mt-4">
        <label htmlFor={valueId} className="mb-1 block text-sm font-semibold">
          {t("planner.value", { n: String(valuePerMin).replace(".", ",") })}
        </label>
        <input
          id={valueId}
          type="range"
          min={0.5}
          max={5}
          step={0.5}
          value={valuePerMin}
          onChange={(event) => setValuePerMin(Number(event.target.value))}
          className="h-11 w-full"
        />
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              aria-pressed={valuePerMin === preset.value}
              onClick={() => setValuePerMin(preset.value)}
              className={`rounded-card border px-3 text-sm ${
                valuePerMin === preset.value
                  ? "border-accent bg-accent text-surface"
                  : "border-line"
              }`}
            >
              {t(`planner.${preset.key}`)}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-ink-muted">{t("planner.valueHint")}</p>
      </div>

      <div className="mt-4">
        <label htmlFor={walkId} className="mb-1 block text-sm font-semibold">
          {t("planner.walkLimit", { n: walkLimit })}
        </label>
        <input
          id={walkId}
          type="range"
          min={MIN_WALK_LIMIT_MIN}
          max={MAX_WALK_LIMIT_MIN}
          step={1}
          value={walkLimit}
          onChange={(event) => setWalkLimit(clampWalkLimit(Number(event.target.value)))}
          className="h-11 w-full"
        />
        <p className="text-xs text-ink-muted">
          {t("planner.walkLimitHint", { meters: walkLimitMeters(walkLimit) })}
        </p>
      </div>

      <button
        type="button"
        disabled={!canSubmit}
        onClick={submit}
        className="mt-4 w-full rounded-card bg-accent px-4 font-semibold text-surface disabled:opacity-50"
      >
        {mutation.isPending ? t("planner.finding") : t("planner.find")}
      </button>

      <div ref={resultsRef} aria-live="polite" className="mt-4">
        {mutation.isError && (
          <div
            role="alert"
            className="rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text"
          >
            <p>{t(errorKey(mutation.error))}</p>
            <button
              type="button"
              onClick={submit}
              className="mt-2 rounded-card border border-line px-4 font-medium"
            >
              {t("plan.retry")}
            </button>
          </div>
        )}
        {result && (
          <ResultCards
            result={result}
            selectedLabel={props.selectedLabel}
            onSelect={props.onSelectLabel}
          />
        )}
      </div>
    </section>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex w-11 items-center justify-center rounded-card text-lg disabled:opacity-30"
    >
      {children}
    </button>
  );
}
