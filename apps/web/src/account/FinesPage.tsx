import { useQuery } from "@tanstack/react-query";
import { Phone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { SUPPORT } from "../config";
import { formatUah } from "../plan/format";
import { fetchMyFines, type Escalation, type Fine } from "./accountApi";
import { formatDateTime } from "./format";
import { LoginGate } from "./LoginGate";
import { PayButton } from "./PayButton";

const dateOnly = (iso: string): string => formatDateTime(iso).slice(0, 10);

/** The distinct price steps of the ladder: [400, 400, 600, 800, 1000] -> 400, 600, 800, 1000. */
function ladderSteps(steps: number[]): { amount: number; first: number }[] {
  const result: { amount: number; first: number }[] = [];
  steps.forEach((amount, index) => {
    if (result[result.length - 1]?.amount !== amount) result.push({ amount, first: index });
  });
  return result;
}

/** How the fine grows with repeated violations, and where the driver stands now. */
function FineLadder({ escalation }: { escalation: Escalation }) {
  const { t } = useTranslation();
  const steps = ladderSteps(escalation.steps);
  const nextIndex = Math.min(escalation.priorCount, escalation.steps.length - 1);
  // the step the NEXT fine would fall on
  const current = steps.reduce((best, step, i) => (step.first <= nextIndex ? i : best), 0);

  return (
    <section
      aria-labelledby="ladder-title"
      className="rounded-card border border-line bg-surface p-5"
    >
      <p id="ladder-title" className="eyebrow">
        {t("fines.ladderTitle")}
      </p>
      <p className="mt-1 text-2xl font-extrabold">
        {t("fines.nextFine", { amount: formatUah(escalation.nextAmountUah) })}
      </p>
      <p className="mt-1 text-sm text-ink-muted">
        {escalation.priorCount === 0
          ? t("fines.noPrior")
          : t("fines.prior", { n: escalation.priorCount })}
        {escalation.resetsAt && (
          <> · {t("fines.resets", { date: dateOnly(escalation.resetsAt) })}</>
        )}
      </p>
      <ol className="mt-4 grid grid-cols-4 gap-2" aria-label={t("fines.ladderTitle")}>
        {steps.map((step, i) => (
          <li
            key={step.amount}
            aria-current={i === current ? "step" : undefined}
            className={`rounded-control border px-2 py-2 text-center ${
              i === current
                ? "border-accent bg-accent-soft"
                : i < current
                  ? "border-line bg-surface-muted"
                  : "border-line"
            }`}
          >
            <p className="text-lg font-extrabold tabular">{step.amount}</p>
            <p className="text-[11px] text-ink-muted">
              {i === steps.length - 1
                ? t("fines.stepFrom", { n: step.first + 1 })
                : step.first + 1 === (steps[i + 1]?.first ?? 0)
                  ? t("fines.stepOne", { n: step.first + 1 })
                  : t("fines.stepRange", { from: step.first + 1, to: steps[i + 1]!.first })}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function FineCard({ fine }: { fine: Fine }) {
  const { t } = useTranslation();
  const unpaid = fine.status === "ISSUED";

  return (
    <li className="rounded-card border border-line bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">{t("fines.number", { id: fine.id })}</p>
          <p className="mt-1 font-bold">{fine.site.name}</p>
          <p className="text-sm text-ink-muted">
            {fine.plate} · {t("fines.issued", { date: formatDateTime(fine.issuedAt) })}
          </p>
          {fine.note && (
            <p className="text-sm text-ink-muted">{t("fines.note", { note: fine.note })}</p>
          )}
        </div>
        <span
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
            unpaid ? "bg-danger-bg text-danger-text" : "bg-success-bg text-success-text"
          }`}
        >
          {unpaid ? t("fines.unpaid") : t("fines.paid")}
        </span>
      </div>
      {unpaid && (
        <div className="mt-4 border-t border-line pt-4">
          <p className="text-3xl font-extrabold tabular">{formatUah(fine.amountDueUah)}</p>
          <p className="mt-1 text-sm text-ink-muted">
            {fine.discounted
              ? t("fines.discount", { date: dateOnly(fine.discountUntil) })
              : t("fines.noDiscount")}
            {fine.discounted && (
              <> · {t("fines.fullAmount", { amount: formatUah(fine.amountUah) })}</>
            )}
          </p>
          <p className="text-sm text-ink-muted">
            {t("fines.dueUntil", { date: dateOnly(fine.dueAt) })}
          </p>
          <PayButton target={{ kind: "fine", id: fine.id }} amountUah={fine.amountDueUah} />
          <Link
            to="/support"
            className="mt-1 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent underline"
          >
            <Phone aria-hidden="true" size={16} />
            {t("fines.appeal", { phone: SUPPORT.phone })}
          </Link>
        </div>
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
    <div className="space-y-4">
      <FineLadder escalation={fines.data.escalation} />
      <h2 className="eyebrow pt-2">{t("fines.title")}</h2>
      {fines.data.fines.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("fines.empty")}</p>
      ) : (
        <ul className="space-y-3">
          {fines.data.fines.map((fine) => (
            <FineCard key={fine.id} fine={fine} />
          ))}
        </ul>
      )}
    </div>
  );
}

export function FinesPage() {
  return (
    <LoginGate>
      <FinesContent />
    </LoginGate>
  );
}
