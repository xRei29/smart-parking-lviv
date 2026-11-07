import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { RoleGate } from "../account/RoleGate";
import { HolidaysEditor } from "./HolidaysEditor";
import { StatsPanel } from "./StatsPanel";
import { fetchTariffs } from "./staffApi";
import { TariffEditor } from "./TariffEditor";

type Tab = "tariffs" | "holidays" | "stats";
const TABS: Tab[] = ["tariffs", "holidays", "stats"];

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
    <div className="space-y-3">
      {tariffs.data.map((tariff) => (
        // The editor keeps its own form state, so the "saved" note stays after the list reloads.
        <TariffEditor key={tariff.id} tariff={tariff} />
      ))}
    </div>
  );
}

function AdminContent() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("tariffs");

  return (
    <>
      <h2 className="mb-2 text-sm font-semibold">{t("admin.title")}</h2>
      <div role="tablist" aria-label={t("admin.title")} className="mb-3 flex gap-1">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={tab === item}
            onClick={() => setTab(item)}
            className={`flex-1 rounded-card border px-2 text-sm font-medium ${
              tab === item ? "border-accent bg-accent text-surface" : "border-line"
            }`}
          >
            {t(`admin.tabs.${item}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "tariffs" && <TariffsTab />}
        {tab === "holidays" && <HolidaysEditor />}
        {tab === "stats" && <StatsPanel />}
      </div>
    </>
  );
}

/** `/admin`: tariffs, holidays and statistics. Only for the administrator role. */
export function AdminPage() {
  return (
    <RoleGate role="admin">
      <AdminContent />
    </RoleGate>
  );
}
