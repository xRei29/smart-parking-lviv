import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { errorKey } from "../account/errors";
import { addHoliday, fetchHolidays, removeHoliday } from "./staffApi";

const inputClass =
  "min-h-11 w-full rounded-card border border-line bg-surface px-3 text-base text-ink";

/** "2026-12-25" -> "25.12.2026" */
const showDate = (iso: string): string => iso.split("-").reverse().join(".");

/** Public holidays: on these days parking is free, whatever the weekday windows say. */
export function HolidaysEditor() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const yearId = useId();
  const dateId = useId();
  const nameId = useId();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [date, setDate] = useState("");
  const [name, setName] = useState("");

  const holidays = useQuery({
    queryKey: ["admin", "holidays", year],
    queryFn: () => fetchHolidays(year),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin", "holidays"] });

  const add = useMutation({
    mutationFn: () => addHoliday({ date, name: name.trim() }),
    onSuccess: async () => {
      setDate("");
      setName("");
      await refresh();
    },
  });
  const remove = useMutation({ mutationFn: removeHoliday, onSuccess: refresh });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (date && name.trim()) add.mutate();
  };

  return (
    <section aria-label={t("admin.holidaysTitle")}>
      <h3 className="mb-2 text-sm font-semibold">{t("admin.holidaysTitle")}</h3>

      <label htmlFor={yearId} className="block text-xs text-ink-muted">
        {t("admin.year")}
      </label>
      <input
        id={yearId}
        type="number"
        min={2000}
        max={2100}
        value={year}
        onChange={(event) => setYear(Number(event.target.value) || year)}
        className={`${inputClass} mb-2 max-w-32`}
      />

      {holidays.isPending && <p className="text-sm text-ink-muted">{t("account.loading")}</p>}
      {holidays.isError && (
        <p role="alert" className="text-sm text-warning-text">
          {t("account.loadError")}
        </p>
      )}
      {holidays.data?.length === 0 && (
        <p className="text-sm text-ink-muted">{t("admin.noHolidays")}</p>
      )}
      {holidays.data && holidays.data.length > 0 && (
        <ul className="mb-3 space-y-1">
          {holidays.data.map((holiday) => (
            <li
              key={holiday.date}
              className="flex items-center justify-between gap-2 rounded-card border border-line pl-3 text-sm"
            >
              <span>
                <b>{showDate(holiday.date)}</b> · {holiday.name}
              </span>
              <button
                type="button"
                aria-label={t("admin.removeHoliday", { name: holiday.name })}
                title={t("admin.removeHoliday", { name: holiday.name })}
                disabled={remove.isPending}
                onClick={() => remove.mutate(holiday.date)}
                className="flex w-11 items-center justify-center text-lg"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {remove.isError && (
        <p role="alert" className="mb-2 text-sm text-warning-text">
          {t(errorKey(remove.error))}
        </p>
      )}

      <form onSubmit={submit} className="rounded-card border border-line p-3">
        <label htmlFor={dateId} className="block text-xs text-ink-muted">
          {t("admin.holidayDate")}
        </label>
        <input
          id={dateId}
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
          className={inputClass}
        />
        <label htmlFor={nameId} className="mt-2 block text-xs text-ink-muted">
          {t("admin.holidayName")}
        </label>
        <input
          id={nameId}
          value={name}
          maxLength={100}
          onChange={(event) => setName(event.target.value)}
          className={inputClass}
        />
        {add.isError && (
          <p role="alert" className="mt-1 text-sm text-warning-text">
            {t(errorKey(add.error))}
          </p>
        )}
        <button
          type="submit"
          disabled={add.isPending || !date || !name.trim()}
          className="mt-2 w-full rounded-card bg-accent px-4 font-semibold text-surface disabled:opacity-50"
        >
          {t("admin.addHoliday")}
        </button>
      </form>
    </section>
  );
}
