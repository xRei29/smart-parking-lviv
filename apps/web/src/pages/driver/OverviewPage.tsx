import { useQuery } from "@tanstack/react-query";
import { Car, MapPinned, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { fetchActiveSessions, fetchMyFines, fetchVehicles } from "../../account/accountApi";
import { formatClock } from "../../account/format";
import { useNow } from "../../account/useNow";
import { useMe } from "../../account/useAuth";
import { formatUah } from "../../plan/format";
import { buttonClass } from "../../ui/Button";
import { Card } from "../../ui/Card";

function Tile({
  to,
  icon: Icon,
  label,
  value,
}: {
  to: string;
  icon: typeof Car;
  label: string;
  value: string;
}) {
  return (
    <Link
      to={to}
      className="flex items-center gap-4 rounded-card border border-line bg-surface p-4 shadow-card transition-transform duration-200 hover:-translate-y-0.5"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent">
        <Icon aria-hidden="true" size={24} />
      </span>
      <span>
        <span className="block text-sm text-ink-muted">{label}</span>
        <span className="block text-2xl font-bold tabular">{value}</span>
      </span>
    </Link>
  );
}

/** `/app`: the driver's start screen: the running session and the numbers that need attention. */
export function OverviewPage() {
  const { t } = useTranslation();
  const me = useMe();
  const now = useNow();
  const sessions = useQuery({
    queryKey: ["sessions", "active"],
    queryFn: fetchActiveSessions,
    refetchInterval: 30_000,
  });
  const vehicles = useQuery({ queryKey: ["vehicles"], queryFn: fetchVehicles });
  const fines = useQuery({ queryKey: ["fines"], queryFn: fetchMyFines });

  const active = sessions.data?.[0];
  const unpaid = fines.data?.fines.filter((fine) => fine.status === "ISSUED") ?? [];
  const unpaidSum = unpaid.reduce((sum, fine) => sum + fine.amountDueUah, 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">
          {t("overview.greeting", { name: me.data?.name ?? "" })}
        </h1>
        <p className="mt-1 text-ink-muted">{t("overview.subtitle")}</p>
      </div>

      <Card className={active ? "border-accent" : ""}>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">
          {t("overview.activeTitle")}
        </h2>
        {sessions.isPending ? (
          <div className="mt-3 h-16 animate-pulse rounded-control bg-surface-muted" />
        ) : active ? (
          <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-display text-4xl font-extrabold tabular">
                {Date.parse(active.paidUntil) > now
                  ? formatClock(Date.parse(active.paidUntil) - now)
                  : t("session.expiredTitle")}
              </p>
              <p className="mt-1 text-ink-muted">
                {active.site.name} · {active.plate}
              </p>
            </div>
            <div className="text-right">
              <p className="text-3xl font-bold tabular">{formatUah(active.feeUah)}</p>
              <Link to="/app/session" className={buttonClass("primary", "mt-2")}>
                {t("overview.openSession")}
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-lg font-semibold">{t("overview.noActive")}</p>
              <p className="text-ink-muted">{t("overview.startHint")}</p>
            </div>
            <Link to="/map" className={buttonClass("primary")}>
              <MapPinned aria-hidden="true" size={18} />
              {t("overview.findParking")}
            </Link>
          </div>
        )}
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Tile
          to="/app/vehicles"
          icon={Car}
          label={t("overview.vehicles")}
          value={vehicles.data ? String(vehicles.data.length) : "…"}
        />
        <Tile
          to="/app/fines"
          icon={TriangleAlert}
          label={t("overview.unpaid")}
          value={fines.data ? (unpaid.length ? formatUah(unpaidSum) : "0") : "…"}
        />
      </div>
    </div>
  );
}
