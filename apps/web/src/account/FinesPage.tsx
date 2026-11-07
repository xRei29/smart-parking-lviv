import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { formatUah } from "../plan/format";
import { fetchMyFines, type Fine } from "./accountApi";
import { formatDateTime } from "./format";
import { LoginGate } from "./LoginGate";
import { PayButton } from "./PayButton";

const dateOnly = (iso: string): string => formatDateTime(iso).slice(0, 10);

function FineCard({ fine }: { fine: Fine }) {
  const { t } = useTranslation();
  const unpaid = fine.status === "ISSUED";

  return (
    <li className="rounded-card border border-line p-3">
      <p className="flex justify-between gap-2 text-sm font-semibold">
        <span>{fine.site.name}</span>
        <span>{unpaid ? t("fines.unpaid") : t("fines.paid")}</span>
      </p>
      <p className="text-xs text-ink-muted">
        {fine.plate} · {t("fines.issued", { date: formatDateTime(fine.issuedAt) })}
      </p>
      {fine.note && (
        <p className="text-xs text-ink-muted">{t("fines.note", { note: fine.note })}</p>
      )}
      {unpaid && (
        <>
          <p className="mt-1 text-lg font-bold">
            {t("fines.toPay", { amount: formatUah(fine.amountDueUah) })}
          </p>
          <p className="text-xs text-ink-muted">
            {fine.discounted
              ? t("fines.discount", { date: dateOnly(fine.discountUntil) })
              : t("fines.noDiscount")}
            {fine.discounted && (
              <> · {t("fines.fullAmount", { amount: formatUah(fine.amountUah) })}</>
            )}
          </p>
          <p className="text-xs text-ink-muted">
            {t("fines.dueUntil", { date: dateOnly(fine.dueAt) })}
          </p>
          <PayButton target={{ kind: "fine", id: fine.id }} amountUah={fine.amountDueUah} />
        </>
      )}
    </li>
  );
}

function FinesContent() {
  const { t } = useTranslation();
  const fines = useQuery({ queryKey: ["fines"], queryFn: fetchMyFines });

  if (fines.isPending) return <p className="text-sm text-ink-muted">{t("account.loading")}</p>;
  if (fines.isError) {
    return (
      <div role="alert" className="rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
        <p>{t("account.loadError")}</p>
        <button
          type="button"
          onClick={() => void fines.refetch()}
          className="mt-2 rounded-card border border-line px-4 font-medium"
        >
          {t("account.retry")}
        </button>
      </div>
    );
  }

  return (
    <>
      <h2 className="mb-2 text-sm font-semibold">{t("fines.title")}</h2>
      {fines.data.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("fines.empty")}</p>
      ) : (
        <ul className="space-y-2">
          {fines.data.map((fine) => (
            <FineCard key={fine.id} fine={fine} />
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-ink-muted">{t("fines.demoNote")}</p>
    </>
  );
}

export function FinesPage() {
  return (
    <LoginGate>
      <FinesContent />
    </LoginGate>
  );
}
