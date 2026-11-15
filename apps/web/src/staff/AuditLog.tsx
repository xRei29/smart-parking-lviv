import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { formatDateTime } from "../account/format";
import { fetchAudit, type AuditEntry } from "./staffApi";

/** One line of the log in words; unknown actions show their code. */
function describe(entry: AuditEntry, t: TFunction): string {
  const key = `audit.actions.${entry.action}`;
  const text = t(key, { target: entry.target ?? "", ...entry.detail, defaultValue: entry.action });
  return text;
}

/** What the staff did: sign-ins, tariff and holiday changes, fines, two-factor changes. */
export function AuditLog() {
  const { t } = useTranslation();
  const log = useQuery({ queryKey: ["admin", "audit"], queryFn: () => fetchAudit(100) });

  if (log.isPending) return <p className="text-sm text-ink-muted">{t("account.loading")}</p>;
  if (log.isError) {
    return (
      <p role="alert" className="text-sm text-warning-text">
        {t("account.loadError")}
      </p>
    );
  }
  if (log.data.length === 0) return <p className="text-sm text-ink-muted">{t("audit.empty")}</p>;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xl font-bold">{t("audit.title")}</h3>
        <button
          type="button"
          disabled={log.isFetching}
          onClick={() => void log.refetch()}
          className="min-h-11 px-3 text-sm font-semibold text-accent"
        >
          {t("admin.refresh")}
        </button>
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
        {log.data.map((entry) => (
          <li key={entry.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
            <div className="min-w-0">
              <p className="font-semibold">{describe(entry, t)}</p>
              <p className="text-ink-muted">
                {entry.actorRole
                  ? t(`account.role.${entry.actorRole}`, { defaultValue: entry.actorRole })
                  : t("audit.nobody")}
                {entry.actorId ? ` #${entry.actorId}` : ""}
              </p>
            </div>
            <time dateTime={entry.createdAt} className="shrink-0 text-xs text-ink-muted tabular">
              {formatDateTime(entry.createdAt)}
            </time>
          </li>
        ))}
      </ul>
    </div>
  );
}
