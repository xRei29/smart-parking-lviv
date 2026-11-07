import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiRequestError } from "../api";
import { errorKey } from "../account/errors";
import { saveTariff, type Tariff } from "./staffApi";
import {
  DAY_KEYS,
  DEFAULT_WINDOW,
  newWindowId,
  parseForm,
  toForm,
  toggleDay,
  type FormError,
  type TariffForm,
  type WindowForm,
} from "./tariffForm";

const inputClass =
  "min-h-11 w-full rounded-card border border-line bg-surface px-3 text-base text-ink";

function WindowRow({
  window,
  index,
  onChange,
  onRemove,
}: {
  window: WindowForm;
  index: number;
  onChange: (next: WindowForm) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const fromId = useId();
  const toId = useId();
  return (
    <li className="rounded-card border border-line p-2">
      <div role="group" aria-label={t("admin.windows")} className="mb-2 flex flex-wrap gap-1">
        {DAY_KEYS.map((key, i) => (
          <button
            key={key}
            type="button"
            aria-pressed={window.days.includes(i + 1)}
            onClick={() => onChange(toggleDay(window, i + 1))}
            className={`min-w-11 rounded-card border px-2 text-sm ${
              window.days.includes(i + 1) ? "border-accent bg-accent text-surface" : "border-line"
            }`}
          >
            {t(`admin.days.${key}`)}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <label htmlFor={fromId} className="block text-xs text-ink-muted">
            {t("admin.from")}
          </label>
          <input
            id={fromId}
            type="time"
            value={window.from}
            onChange={(event) => onChange({ ...window, from: event.target.value })}
            className={inputClass}
          />
        </div>
        <div className="flex-1">
          <label htmlFor={toId} className="block text-xs text-ink-muted">
            {t("admin.to")}
          </label>
          <input
            id={toId}
            type="time"
            value={window.to}
            onChange={(event) => onChange({ ...window, to: event.target.value })}
            className={inputClass}
          />
        </div>
        <button
          type="button"
          aria-label={t("admin.removeWindow", { n: index + 1 })}
          title={t("admin.removeWindow", { n: index + 1 })}
          onClick={onRemove}
          className="flex w-11 items-center justify-center rounded-card border border-line text-lg"
        >
          ✕
        </button>
      </div>
    </li>
  );
}

/** One tariff: rate, billing step, max stay and the paid windows. The server validates again. */
export function TariffEditor({ tariff }: { tariff: Tariff }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const rateId = useId();
  const stepId = useId();
  const stayId = useId();
  const [form, setForm] = useState<TariffForm>(() => toForm(tariff));
  const [errors, setErrors] = useState<FormError[]>([]);
  const [saved, setSaved] = useState(false);

  const save = useMutation({
    mutationFn: (change: Parameters<typeof saveTariff>[1]) => saveTariff(tariff.id, change),
    onSuccess: async () => {
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: ["admin", "tariffs"] });
    },
  });

  const edit = (next: Partial<TariffForm>) => {
    setForm((current) => ({ ...current, ...next }));
    setSaved(false);
    setErrors([]);
  };

  const submit = () => {
    const parsed = parseForm(form);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors([]);
    save.mutate(parsed.change);
  };

  const serverMessage =
    save.error instanceof ApiRequestError && save.error.code === "overlapping_windows"
      ? save.error.message
      : save.isError
        ? t(errorKey(save.error))
        : null;

  return (
    <section
      aria-label={t("admin.tariffTitle", { code: tariff.code })}
      className="rounded-card border border-line p-3"
    >
      <h3 className="text-base font-bold">{t("admin.tariffTitle", { code: tariff.code })}</h3>
      <p className="mb-2 text-xs text-ink-muted">
        {t("admin.tariffZones", {
          zones: tariff.zones.map((z) => z.name).join(", ") || "—",
          n: tariff.sites,
        })}
      </p>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor={rateId} className="block text-xs text-ink-muted">
            {t("admin.rate")}
          </label>
          <input
            id={rateId}
            inputMode="decimal"
            value={form.rate}
            onChange={(event) => edit({ rate: event.target.value })}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor={stepId} className="block text-xs text-ink-muted">
            {t("admin.step")}
          </label>
          <input
            id={stepId}
            inputMode="numeric"
            value={form.step}
            onChange={(event) => edit({ step: event.target.value })}
            className={inputClass}
          />
        </div>
      </div>
      <div className="mt-2">
        <label htmlFor={stayId} className="block text-xs text-ink-muted">
          {t("admin.maxStay")}
        </label>
        <input
          id={stayId}
          inputMode="numeric"
          value={form.maxStay}
          onChange={(event) => edit({ maxStay: event.target.value })}
          className={inputClass}
        />
      </div>

      <h4 className="mb-1 mt-3 text-sm font-semibold">{t("admin.windows")}</h4>
      {form.windows.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("admin.noWindows")}</p>
      ) : (
        <ul className="space-y-2">
          {form.windows.map((window, index) => (
            <WindowRow
              key={window.id}
              window={window}
              index={index}
              onChange={(next) =>
                edit({ windows: form.windows.map((w) => (w.id === next.id ? next : w)) })
              }
              onRemove={() => edit({ windows: form.windows.filter((w) => w.id !== window.id) })}
            />
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={() =>
          edit({
            windows: [
              ...form.windows,
              { id: newWindowId(), ...DEFAULT_WINDOW, days: [...DEFAULT_WINDOW.days] },
            ],
          })
        }
        className="mt-2 rounded-card border border-line px-4 text-sm"
      >
        {t("admin.addWindow")}
      </button>

      {errors.length > 0 && (
        <ul role="alert" className="mt-2 list-disc pl-5 text-sm text-warning-text">
          {errors.map((error) => (
            <li key={error}>{t(`admin.formError.${error}`)}</li>
          ))}
        </ul>
      )}
      {serverMessage && (
        <p role="alert" className="mt-2 text-sm text-warning-text">
          {serverMessage}
        </p>
      )}
      {saved && (
        <p role="status" className="mt-2 text-sm font-medium">
          {t("admin.saved")}. {t("admin.changeNote")}
        </p>
      )}
      <button
        type="button"
        disabled={save.isPending}
        onClick={submit}
        className="mt-3 w-full rounded-card bg-accent px-4 font-semibold text-surface disabled:opacity-50"
      >
        {save.isPending ? t("admin.saving") : t("admin.save")}
      </button>
    </section>
  );
}
