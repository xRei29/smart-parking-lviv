import type { PaidWindow } from "@smart-parking/domain";
import { ApiError, notFound } from "../../errors.js";
import type { AdminRepo, HolidayRow, Stats, TariffChange, TariffRow } from "./repo.js";

export interface AdminService {
  tariffs(): Promise<TariffRow[]>;
  updateTariff(id: number, change: TariffChange): Promise<TariffRow>;
  holidays(year: number | undefined): Promise<HolidayRow[]>;
  addHoliday(holiday: HolidayRow): Promise<HolidayRow>;
  removeHoliday(date: string): Promise<void>;
  stats(): Promise<Stats>;
}

const minutes = (clock: string): number => {
  const [h, m] = clock.split(":").map(Number);
  return h! * 60 + m!;
};

/**
 * Two paid windows on the same weekday must not overlap: the admin most likely made a mistake,
 * and a double-counted hour would be a wrong price. Returns a message, or null if all is well.
 */
export function windowsProblem(windows: readonly PaidWindow[]): string | null {
  for (let day = 1; day <= 7; day++) {
    const ofDay = windows
      .filter((w) => w.days.includes(day))
      .sort((a, b) => minutes(a.from) - minutes(b.from));
    for (let i = 1; i < ofDay.length; i++) {
      if (minutes(ofDay[i]!.from) < minutes(ofDay[i - 1]!.to)) {
        return `Платні вікна перетинаються в день ${day}: ${ofDay[i - 1]!.from}–${ofDay[i - 1]!.to} і ${ofDay[i]!.from}–${ofDay[i]!.to}`;
      }
    }
  }
  return null;
}

export function createAdminService(repo: AdminRepo): AdminService {
  return {
    tariffs: () => repo.listTariffs(),

    async updateTariff(id, change) {
      const problem = windowsProblem(change.paidWindows);
      if (problem) throw new ApiError(422, "overlapping_windows", problem);
      // Rates are kept to kopecks.
      const tariff = await repo.updateTariff(id, {
        ...change,
        rateUahPerHour: Math.round(change.rateUahPerHour * 100) / 100,
      });
      if (!tariff) throw notFound("Тариф");
      return tariff;
    },

    holidays: (year) => repo.listHolidays(year),

    async addHoliday(holiday) {
      await repo.upsertHoliday(holiday);
      return holiday;
    },

    async removeHoliday(date) {
      if (!(await repo.deleteHoliday(date))) throw notFound("Свято");
    },

    stats: () => repo.stats(),
  };
}
