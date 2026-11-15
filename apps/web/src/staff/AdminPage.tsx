import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { RoleGate } from "../account/RoleGate";
import { AuditLog } from "./AuditLog";
import { HolidaysEditor } from "./HolidaysEditor";
import { StatsPanel } from "./StatsPanel";
import { fetchTariffs } from "./staffApi";
import { TariffEditor } from "./TariffEditor";

type Tab = "tariffs" | "holidays" | "stats" | "audit";
const TABS: Tab[] = ["stats", "tariffs", "holidays", "audit"];

function TariffsTab() {
  const { t } = useTranslation();
  const tariffs = useQuery({ queryKey: ["admin", "tariffs"], queryFn: fetchTariffs });

  if (tariffs.isPending) return <p className="text-sm text-ink-muted">{t("account.loading")}</p>;
  if (tariffs.isError) {
    return (
      <div role="alert" className="rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
        <p>{t("account.loadError")}</p>
        <button
          type="button"
          onClick={() => void tariffs.refetch()}
          className="mt-2 rounded-card border border-line px-4 font-medium"
        >
          {t("account.retry")}
        </button>
      </div>
    );
  }
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {tariffs.data.map((tariff) => (
        // The editor keeps its own form state, so the "saved" note stays after the list reloads.
        <TariffEditor key={tariff.id} tariff={tariff} />
      ))}
    </div>
  );
}

function AdminContent() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("stats");

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-extrabold tracking-tight">{t("admin.title")}</h1>
        <div
          role="tablist"
          aria-label={t("admin.title")}
          className="flex w-full gap-1 overflow-x-auto rounded-control bg-surface-sunken p-1 sm:w-auto"
        >
          {TABS.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={tab === item}
              onClick={() => setTab(item)}
              className={`shrink-0 grow rounded-control px-3 text-sm font-semibold transition-colors sm:grow-0 sm:px-4 ${
                tab === item
                  ? "bg-surface text-accent shadow-card"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {t(`admin.tabs.${item}`)}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel">
        {tab === "tariffs" && <TariffsTab />}
        {tab === "holidays" && <HolidaysEditor />}
        {tab === "stats" && <StatsPanel />}
        {tab === "audit" && <AuditLog />}
      </div>
    </>
  );
}

/** `/admin`: tariffs, holidays and statistics. Only for the administrator role. */
export function AdminPage() {
  return (
    <RoleGate role="admin">
      <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:px-10">
        <AdminContent />
      </div>
    </RoleGate>
  );
}
