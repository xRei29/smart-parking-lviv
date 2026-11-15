import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { formatUah } from "../plan/format";
import { Analytics } from "./Analytics";
import { fetchStats } from "./staffApi";

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-1 font-display text-2xl font-extrabold tabular">{value}</dd>
    </div>
  );
}

/** Simple numbers for the administrator. */
export function StatsPanel() {
  const { t } = useTranslation();
  const stats = useQuery({ queryKey: ["admin", "stats"], queryFn: fetchStats });

  if (stats.isPending) return <p className="text-sm text-ink-muted">{t("account.loading")}</p>;
  if (stats.isError) {
    return (
      <div role="alert" className="rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
        <p>{t("account.loadError")}</p>
        <button
          type="button"
          onClick={() => void stats.refetch()}
          className="mt-2 rounded-card border border-line px-4 font-medium"
        >
          {t("account.retry")}
        </button>
      </div>
    );
  }

  const s = stats.data;
  const none = t("admin.stats.none");
  return (
    <section aria-label={t("admin.statsTitle")}>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">{t("admin.statsTitle")}</h3>
        <button
          type="button"
          disabled={stats.isFetching}
          onClick={() => void stats.refetch()}
          className="rounded-card border border-line px-3 text-sm"
        >
          {t("admin.refresh")}
        </button>
      </div>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        <Stat label={t("admin.stats.drivers")} value={s.users.drivers} />
        <Stat label={t("admin.stats.vehicles")} value={s.users.vehicles} />
        <Stat label={t("admin.stats.activeSessions")} value={s.sessions.active} />
        <Stat label={t("admin.stats.completedSessions")} value={s.sessions.completedLast30Days} />
        <Stat label={t("admin.stats.revenue")} value={formatUah(s.payments.revenueUah)} />
        <Stat
          label={t("admin.stats.revenue30")}
          value={formatUah(s.payments.revenueLast30DaysUah)}
        />
        <Stat label={t("admin.stats.paymentsOk")} value={s.payments.succeeded} />
        <Stat label={t("admin.stats.paymentsFailed")} value={s.payments.failed} />
        <Stat label={t("admin.stats.finesIssued")} value={s.fines.issued} />
        <Stat label={t("admin.stats.finesPaid")} value={s.fines.paid} />
        <Stat label={t("admin.stats.finesUnpaid")} value={s.fines.unpaid} />
        <Stat label={t("admin.stats.plannerRequests")} value={s.planner.requestsLast24h} />
        <Stat label={t("admin.stats.plannerAvg")} value={s.planner.avgMs ?? none} />
        <Stat label={t("admin.stats.plannerP95")} value={s.planner.p95Ms ?? none} />
      </dl>
      <Analytics />
    </section>
  );
}
