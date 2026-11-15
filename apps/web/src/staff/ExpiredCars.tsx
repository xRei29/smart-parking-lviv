import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { formatDuration } from "../plan/format";
import { fetchExpiredCars } from "./staffApi";

/**
 * The cars at the chosen site whose paid time has run out. The inspector taps one to check it
 * (and may then write a fine). The list is refreshed while the page is open.
 */
export function ExpiredCars({
  siteId,
  onPick,
}: {
  siteId: number;
  onPick: (plate: string) => void;
}) {
  const { t } = useTranslation();
  const list = useQuery({
    queryKey: ["inspector", "expired", siteId],
    queryFn: () => fetchExpiredCars(siteId),
    refetchInterval: 30_000,
  });
  const cars = list.data?.cars ?? [];

  return (
    <section aria-labelledby="expired-title" className="mt-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="expired-title" className="eyebrow">
          {t("inspector.expiredTitle")}
          {list.data && ` · ${cars.length}`}
        </h2>
        <button
          type="button"
          disabled={list.isFetching}
          onClick={() => void list.refetch()}
          className="min-h-11 px-2 text-sm font-semibold text-accent"
        >
          {t("admin.refresh")}
        </button>
      </div>
      {list.isPending && <p className="text-sm text-ink-muted">{t("account.loading")}</p>}
      {list.isError && (
        <p role="alert" className="text-sm text-warning-text">
          {t("account.loadError")}
        </p>
      )}
      {list.data && cars.length === 0 && (
        <p className="text-sm text-ink-muted">{t("inspector.expiredNone")}</p>
      )}
      {cars.length > 0 && (
        <ul className="mt-1 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {cars.map((car) => (
            <li key={car.sessionId} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="font-bold tracking-wide tabular">{car.plate}</p>
                <p className="text-xs text-ink-muted">
                  {t("inspector.overdue", { time: formatDuration(car.overdueMin) })}
                  {car.fined && (
                    <span className="ml-2 rounded-full bg-danger-bg px-2 py-0.5 font-semibold text-danger-text">
                      {t("inspector.alreadyFined")}
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                aria-label={t("inspector.checkPlate", { plate: car.plate })}
                onClick={() => onPick(car.plate)}
                className="min-h-11 shrink-0 rounded-control border border-line-strong px-3 text-sm font-semibold hover:bg-surface-muted"
              >
                {t("inspector.check")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
