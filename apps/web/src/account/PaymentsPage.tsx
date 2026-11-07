import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { formatUah } from "../plan/format";
import { fetchPayments, fetchSessionHistory, type Payment } from "./accountApi";
import { formatDateTime } from "./format";
import { LoginGate } from "./LoginGate";
import { PayButton } from "./PayButton";

function statusText(payment: Payment, t: (key: string) => string): string {
  if (payment.status === "SUCCEEDED") return t("payments.succeeded");
  if (payment.status === "FAILED") return t("payments.failed");
  return t("payments.pending");
}

function PaymentsContent() {
  const { t } = useTranslation();
  const payments = useQuery({ queryKey: ["payments"], queryFn: fetchPayments });
  const sessions = useQuery({ queryKey: ["sessions", "history"], queryFn: fetchSessionHistory });

  if (payments.isPending || sessions.isPending) {
    return <p className="text-sm text-ink-muted">{t("account.loading")}</p>;
  }
  if (payments.isError || sessions.isError) {
    return (
      <div role="alert" className="rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
        <p>{t("account.loadError")}</p>
        <button
          type="button"
          onClick={() => {
            void payments.refetch();
            void sessions.refetch();
          }}
          className="mt-2 rounded-card border border-line px-4 font-medium"
        >
          {t("account.retry")}
        </button>
      </div>
    );
  }

  const unpaid = sessions.data.filter((s) => s.feeUah > 0 && !s.paid);

  return (
    <>
      <h2 className="mb-2 text-sm font-semibold">{t("payments.toPay")}</h2>
      {unpaid.length === 0 ? (
        <p className="mb-3 text-sm text-ink-muted">{t("payments.nothingToPay")}</p>
      ) : (
        <ul className="mb-3 space-y-2">
          {unpaid.map((session) => (
            <li key={session.id} className="rounded-card border border-line p-3">
              <p className="flex justify-between gap-2 text-sm font-semibold">
                <span>{session.site.name}</span>
                <span>{formatUah(session.feeUah)}</span>
              </p>
              <p className="text-xs text-ink-muted">
                {t("payments.forSession", { id: session.id })} · {session.plate}
              </p>
              <PayButton target={{ kind: "session", id: session.id }} amountUah={session.feeUah} />
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-2 mt-4 text-sm font-semibold">{t("payments.history")}</h2>
      {payments.data.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("payments.empty")}</p>
      ) : (
        <ul className="space-y-2">
          {payments.data.map((payment) => (
            <li key={payment.id} className="rounded-card border border-line p-3 text-sm">
              <p className="flex justify-between gap-2 font-semibold">
                <span>{t("payments.forSession", { id: payment.targetId })}</span>
                <span>{formatUah(payment.amountUah)}</span>
              </p>
              <p className="text-xs text-ink-muted">
                {formatDateTime(payment.createdAt)} · {statusText(payment, t)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function PaymentsPage() {
  return (
    <LoginGate>
      <PaymentsContent />
    </LoginGate>
  );
}
