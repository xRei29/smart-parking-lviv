import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Download, Printer } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatUah } from "../plan/format";
import { deleteCard, fetchCards, fetchPayments, makeCardDefault, type Payment } from "./accountApi";
import { formatDateTime } from "./format";
import { LoginGate } from "./LoginGate";
import { downloadText, paymentsCsv, printReceipt, receiptHtml } from "./receipt";

const BRAND = { visa: "Visa", mastercard: "Mastercard" } as const;

/** The texts of a printed receipt. */
export function receiptLabels(t: (key: string) => string) {
  return {
    title: t("pay.receipt.title"),
    what: t("pay.receipt.for"),
    card: t("pay.receipt.card"),
    number: t("pay.receipt.number"),
    date: t("pay.receipt.date"),
    total: t("pay.receipt.total"),
    thanks: t("pay.receipt.thanks"),
    service: t("appTitle"),
  };
}

function statusText(payment: Payment, t: (key: string) => string): string {
  if (payment.status === "SUCCEEDED") return t("payments.succeeded");
  if (payment.status === "FAILED") return t("payments.failed");
  return t("payments.pending");
}

/** The saved cards, and the switch that pays a session automatically when it is stopped. */
function SavedCards() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const cards = useQuery({ queryKey: ["cards"], queryFn: fetchCards });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["cards"] });
  const remove = useMutation({ mutationFn: deleteCard, onSuccess: refresh });
  const makeDefault = useMutation({ mutationFn: makeCardDefault, onSuccess: refresh });

  if (!cards.data) return null;
  const list = cards.data.cards;

  return (
    <section aria-labelledby="saved-cards-title" className="space-y-3">
      <h2 id="saved-cards-title" className="eyebrow">
        {t("cards.title")}
      </h2>
      {list.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("cards.none")}</p>
      ) : (
        <>
          <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
            {list.map((card) => (
              <li key={card.id} className="flex items-center justify-between gap-3 px-5 py-2">
                <p className="flex items-center gap-2 font-semibold tabular">
                  <CreditCard aria-hidden="true" size={16} />
                  {BRAND[card.brand as keyof typeof BRAND] ?? ""} •••• {card.last4}
                  {card.isDefault && (
                    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">
                      {t("cards.default")}
                    </span>
                  )}
                </p>
                <div className="flex items-center">
                  {!card.isDefault && (
                    <button
                      type="button"
                      onClick={() => makeDefault.mutate(card.id)}
                      className="min-h-11 px-2 text-sm font-semibold text-accent"
                    >
                      {t("cards.makeDefault")}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={t("cards.remove", { last4: card.last4 })}
                    onClick={() => remove.mutate(card.id)}
                    className="min-h-11 px-2 text-sm font-semibold text-danger-text"
                  >
                    {t("cards.removeShort")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function PaymentsContent() {
  const { t } = useTranslation();
  const payments = useQuery({ queryKey: ["payments"], queryFn: fetchPayments });

  if (payments.isPending) {
    return <p className="text-sm text-ink-muted">{t("account.loading")}</p>;
  }
  if (payments.isError) {
    return (
      <div role="alert" className="rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
        <p>{t("account.loadError")}</p>
        <button
          type="button"
          onClick={() => {
            void payments.refetch();
          }}
          className="mt-2 rounded-card border border-line px-4 font-medium"
        >
          {t("account.retry")}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <SavedCards />

      <div className="flex items-center justify-between gap-3 pt-2">
        <h2 className="eyebrow">{t("payments.history")}</h2>
        {payments.data.length > 0 && (
          <button
            type="button"
            onClick={() => downloadText("payments.csv", paymentsCsv(payments.data))}
            className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent"
          >
            <Download aria-hidden="true" size={16} />
            {t("payments.exportCsv")}
          </button>
        )}
      </div>
      {payments.data.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("payments.empty")}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {payments.data.map((payment) => (
            <li key={payment.id} className="flex items-center justify-between gap-3 px-5 py-3">
              <div className="min-w-0">
                <p className="font-semibold">
                  {payment.targetType === "fine"
                    ? t("payments.forFine", { id: payment.targetId })
                    : payment.targetType === "order"
                      ? t("payments.forOrder", { id: payment.targetId })
                      : t("payments.forSession", { id: payment.targetId })}
                </p>
                <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
                  <span>{formatDateTime(payment.createdAt)}</span>
                  <span>·</span>
                  <span>{statusText(payment, t)}</span>
                  {payment.cardLast4 && (
                    <span className="inline-flex items-center gap-1 tabular">
                      <CreditCard aria-hidden="true" size={14} />
                      {BRAND[payment.cardBrand as keyof typeof BRAND] ?? ""} ••••{" "}
                      {payment.cardLast4}
                    </span>
                  )}
                </p>
                {payment.status === "SUCCEEDED" && (
                  <p className="text-xs text-ink-muted tabular">
                    {t("pay.receipt.number")} {payment.receiptNo}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-col items-end">
                <p
                  className={`text-lg font-extrabold tabular ${
                    payment.status === "FAILED" ? "text-ink-muted line-through" : ""
                  }`}
                >
                  {formatUah(payment.amountUah)}
                </p>
                {payment.status === "SUCCEEDED" && (
                  <button
                    type="button"
                    onClick={() =>
                      printReceipt(
                        receiptHtml(
                          payment,
                          payment.targetType === "fine"
                            ? t("payments.forFine", { id: payment.targetId })
                            : payment.targetType === "order"
                              ? t("payments.forOrder", { id: payment.targetId })
                              : t("payments.forSession", { id: payment.targetId }),
                          receiptLabels(t),
                        ),
                      )
                    }
                    className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent"
                  >
                    <Printer aria-hidden="true" size={14} />
                    {t("pay.receiptPdf")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PaymentsPage() {
  return (
    <LoginGate>
      <PaymentsContent />
    </LoginGate>
  );
}
