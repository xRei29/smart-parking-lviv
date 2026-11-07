// The tariff form of the admin screen: text fields <-> the request of the API.
import type { PaidWindow, Tariff, TariffChange } from "./staffApi";

export interface WindowForm {
  /** Only for React keys. */
  id: number;
  days: number[];
  from: string;
  to: string;
}

export interface TariffForm {
  rate: string;
  step: string;
  /** Empty = no limit. */
  maxStay: string;
  windows: WindowForm[];
}

export type FormError = "rate" | "step" | "maxStay" | "windows" | "overlap";

let nextId = 1;
export const newWindowId = (): number => nextId++;

export const DEFAULT_WINDOW: Omit<WindowForm, "id"> = {
  days: [1, 2, 3, 4, 5, 6, 7],
  from: "08:00",
  to: "20:00",
};

export function toForm(tariff: Tariff): TariffForm {
  return {
    rate: String(tariff.rateUahPerHour),
    step: String(tariff.billingStepMin),
    maxStay: tariff.maxStayMin === null ? "" : String(tariff.maxStayMin),
    windows: tariff.paidWindows.map((w) => ({ id: newWindowId(), ...w, days: [...w.days] })),
  };
}

const minutes = (clock: string): number => {
  const [h, m] = clock.split(":").map(Number);
  return h! * 60 + m!;
};

const validClock = (clock: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(clock);

/** True when two windows are paid at the same time on some weekday. */
export function windowsOverlap(windows: readonly PaidWindow[]): boolean {
  for (let day = 1; day <= 7; day++) {
    const ofDay = windows
      .filter((w) => w.days.includes(day))
      .sort((a, b) => minutes(a.from) - minutes(b.from));
    for (let i = 1; i < ofDay.length; i++) {
      if (minutes(ofDay[i]!.from) < minutes(ofDay[i - 1]!.to)) return true;
    }
  }
  return false;
}

/** Turns the form into an API request, or lists what is wrong (the server checks again). */
export function parseForm(
  form: TariffForm,
): { ok: true; change: TariffChange } | { ok: false; errors: FormError[] } {
  const errors: FormError[] = [];

  const rate = Number(form.rate.trim().replace(",", "."));
  if (form.rate.trim() === "" || !Number.isFinite(rate) || rate < 0 || rate > 1000) {
    errors.push("rate");
  }

  const step = Number(form.step.trim());
  if (form.step.trim() === "" || !Number.isInteger(step) || step < 1 || step > 120) {
    errors.push("step");
  }

  let maxStay: number | null = null;
  if (form.maxStay.trim() !== "") {
    maxStay = Number(form.maxStay.trim());
    if (!Number.isInteger(maxStay) || maxStay < 1 || maxStay > 1440) errors.push("maxStay");
  }

  const windowsOk =
    form.windows.length <= 14 &&
    form.windows.every(
      (w) =>
        w.days.length > 0 &&
        validClock(w.from) &&
        validClock(w.to) &&
        minutes(w.from) < minutes(w.to),
    );
  if (!windowsOk) errors.push("windows");
  else if (windowsOverlap(form.windows)) errors.push("overlap");

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    change: {
      rateUahPerHour: Math.round(rate * 100) / 100,
      billingStepMin: step,
      maxStayMin: maxStay,
      paidWindows: form.windows.map((w) => ({
        days: [...w.days].sort((a, b) => a - b),
        from: w.from,
        to: w.to,
      })),
    },
  };
}

export function toggleDay(window: WindowForm, day: number): WindowForm {
  const days = window.days.includes(day)
    ? window.days.filter((d) => d !== day)
    : [...window.days, day].sort((a, b) => a - b);
  return { ...window, days };
}

/** Short names of the weekdays, Monday first (ISO numbers 1..7). */
export const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
