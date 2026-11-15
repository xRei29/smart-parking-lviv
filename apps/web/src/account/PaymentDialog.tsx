import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CreditCard, Lock, Printer, TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { formatUah } from "../plan/format";
import { Button } from "../ui/Button";
import { INPUT_CLASS } from "../ui/Field";
import {
  fetchCards,
  payTarget,
  saveCard,
  type Payment,
  type PayCard,
  type PayTarget,
} from "./accountApi";
import {
  detectBrand,
  formatCardNumber,
  formatExpiry,
  THREE_DS_CODE,
  TEST_CARDS,
  tokenize,
  validateCard,
  type CardErrors,
  type CardToken,
} from "./cardProvider";
import { errorKey } from "./errors";
import { formatDateTime } from "./format";
import { PayAttempts } from "./payAttempt";
import { printReceipt, receiptHtml } from "./receipt";
import { receiptLabels } from "./PaymentsPage";

/** Lives as long as the page: a retry after a network failure must reuse the same key. */
const attempts = new PayAttempts();

type Step =
  | { name: "form" }
  | { name: "processing" }
  | { name: "threeDs"; card: CardToken }
  | { name: "success"; payment: Payment }
  | { name: "failed"; reason: string };

const BRAND_LABEL = { visa: "Visa", mastercard: "Mastercard", other: "" } as const;

interface Props {
  target: PayTarget;
  amountUah: number;
  /** What is being paid for, in words (for example the parking and its time). */
  label?: string;
  onClose: () => void;
  /** Called after the window of a successful payment is closed. */
  onPaid?: () => void;
}

/**
 * The payment window: card form -> (bank confirmation) -> a clear result. The card number is
 * checked here and turned into a token by the stand-in provider; the server never sees it.
 */
export function PaymentDialog({ target, amountUah, label, onClose, onPaid }: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>({ name: "form" });
  const [number, setNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvv, setCvv] = useState("");
  const [errors, setErrors] = useState<CardErrors>({});
  const [remember, setRemember] = useState(false);
  const [choice, setChoice] = useState<number | "new">("new");
  const [code, setCode] = useState("");
  const [codeWrong, setCodeWrong] = useState(false);
  const paid = useRef(false);
  const cards = useQuery({ queryKey: ["cards"], queryFn: fetchCards });
  const saved = cards.data?.cards ?? [];
  // the default saved card is chosen at once; a new card is typed in on request
  const firstChoice = useRef(true);
  useEffect(() => {
    if (firstChoice.current && cards.data && cards.data.cards.length > 0) {
      firstChoice.current = false;
      setChoice((cards.data.cards.find((c) => c.isDefault) ?? cards.data.cards[0]!).id);
    }
  }, [cards.data]);
  const titleId = useId();
  const numberId = useId();
  const expiryId = useId();
  const cvvId = useId();
  const codeId = useId();
  const slot = `${target.kind}:${target.id}`;
  const busy = step.name === "processing";

  const refresh = () => {
    for (const key of ["sessions", "payments", "fines"]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  // The lists behind the window change only when it closes: the paid item would disappear
  // (and take this window with it) before the person has seen the result.
  const close = () => {
    if (busy) return;
    if (paid.current) refresh();
    onClose();
    if (paid.current) onPaid?.();
  };
  useEffect(
    () => () => {
      if (paid.current) refresh();
    },
    [],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const charge = async (card: CardToken | { savedCardId: number }) => {
    setStep({ name: "processing" });
    const key = "savedCardId" in card ? `saved:${card.savedCardId}` : card.token;
    const payCard: PayCard =
      "savedCardId" in card ? card : { token: card.token, brand: card.brand, last4: card.last4 };
    try {
      const payment = await payTarget(target, attempts.keyFor(slot, key), payCard);
      attempts.settle(slot, key);
      if (payment.status === "SUCCEEDED") {
        paid.current = true;
        if (remember && !("savedCardId" in card)) {
          // the card is remembered only after it has really worked
          await saveCard(card).catch(() => undefined);
          void queryClient.invalidateQueries({ queryKey: ["cards"] });
        }
        setStep({ name: "success", payment });
      } else {
        setStep({ name: "failed", reason: payment.failureReason ?? "gateway_error" });
      }
    } catch (error) {
      // An unknown answer (no connection): the same key is used when the person tries again.
      setStep({ name: "failed", reason: errorKey(error) });
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (choice !== "new") {
      await charge({ savedCardId: choice });
      return;
    }
    const found = validateCard({ number, expiry, cvv });
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setStep({ name: "processing" });
    const card = await tokenize({ number, expiry, cvv });
    if (card.requiresThreeDs) setStep({ name: "threeDs", card });
    else await charge(card);
  };

  const confirmThreeDs = async (event: FormEvent, card: CardToken) => {
    event.preventDefault();
    if (code !== THREE_DS_CODE) {
      setCodeWrong(true);
      return;
    }
    setCodeWrong(false);
    await charge(card);
  };

  const brand = detectBrand(number);
  const what =
    label ??
    (target.kind === "fine"
      ? t("payments.forFine", { id: target.id })
      : t("payments.forSession", { id: target.id }));

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-card border border-line bg-surface p-6 shadow-panel sm:rounded-card"
      >
        {(step.name === "form" || step.name === "processing") && (
          <form onSubmit={submit} noValidate>
            <p className="eyebrow">{t("pay.title")}</p>
            <h2 id={titleId} className="mt-1 text-4xl font-extrabold tabular">
              {formatUah(amountUah)}
            </h2>
            <p className="mt-1 text-sm text-ink-muted">{what}</p>

            {saved.length > 0 && (
              <div role="radiogroup" aria-label={t("cards.saved")} className="mt-5 space-y-2">
                {saved.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    role="radio"
                    aria-checked={choice === card.id}
                    disabled={busy}
                    onClick={() => setChoice(card.id)}
                    className={`flex w-full items-center justify-between rounded-control border px-4 text-left ${
                      choice === card.id ? "border-accent bg-accent-soft" : "border-line-strong"
                    }`}
                  >
                    <span className="font-semibold tabular">
                      {BRAND_LABEL[card.brand]} •••• {card.last4}
                    </span>
                    {card.isDefault && (
                      <span className="text-xs text-ink-muted">{t("cards.default")}</span>
                    )}
                  </button>
                ))}
                <button
                  type="button"
                  role="radio"
                  aria-checked={choice === "new"}
                  disabled={busy}
                  onClick={() => setChoice("new")}
                  className={`flex w-full items-center rounded-control border px-4 text-left font-semibold ${
                    choice === "new" ? "border-accent bg-accent-soft" : "border-line-strong"
                  }`}
                >
                  {t("cards.another")}
                </button>
              </div>
            )}

            <div className={`mt-5 space-y-4 ${choice === "new" ? "" : "hidden"}`}>
              <div>
                <label htmlFor={numberId} className="mb-1 block text-sm font-semibold">
                  {t("card.number")}
                </label>
                <div className="relative">
                  <CreditCard
                    aria-hidden="true"
                    size={18}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
                  />
                  <input
                    id={numberId}
                    inputMode="numeric"
                    autoComplete="cc-number"
                    placeholder="0000 0000 0000 0000"
                    value={number}
                    onChange={(event) => setNumber(formatCardNumber(event.target.value))}
                    aria-invalid={Boolean(errors.number)}
                    disabled={busy}
                    className={`${INPUT_CLASS} pl-10 pr-24 tabular`}
                  />
                  {BRAND_LABEL[brand] && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold uppercase tracking-wide text-accent">
                      {BRAND_LABEL[brand]}
                    </span>
                  )}
                </div>
                {errors.number && (
                  <p role="alert" className="mt-1 text-sm text-danger-text">
                    {t(errors.number)}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={expiryId} className="mb-1 block text-sm font-semibold">
                    {t("card.expiry")}
                  </label>
                  <input
                    id={expiryId}
                    inputMode="numeric"
                    autoComplete="cc-exp"
                    placeholder="MM/YY"
                    value={expiry}
                    onChange={(event) => setExpiry(formatExpiry(event.target.value))}
                    aria-invalid={Boolean(errors.expiry)}
                    disabled={busy}
                    className={`${INPUT_CLASS} tabular`}
                  />
                  {errors.expiry && (
                    <p role="alert" className="mt-1 text-sm text-danger-text">
                      {t(errors.expiry)}
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor={cvvId} className="mb-1 block text-sm font-semibold">
                    CVV
                  </label>
                  <input
                    id={cvvId}
                    type="password"
                    inputMode="numeric"
                    autoComplete="cc-csc"
                    placeholder="•••"
                    maxLength={4}
                    value={cvv}
                    onChange={(event) => setCvv(event.target.value.replace(/\D/g, ""))}
                    aria-invalid={Boolean(errors.cvv)}
                    disabled={busy}
                    className={`${INPUT_CLASS} tabular`}
                  />
                  {errors.cvv && (
                    <p role="alert" className="mt-1 text-sm text-danger-text">
                      {t(errors.cvv)}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {choice === "new" && (
              <label className="mt-4 flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                  className="h-5 w-5"
                />
                {t("cards.remember")}
              </label>
            )}

            <Button type="submit" className="mt-5 min-h-12 w-full text-base" disabled={busy}>
              {busy ? (
                t("payments.paying")
              ) : (
                <>
                  <Lock aria-hidden="true" size={16} />
                  {t("payments.pay", { amount: formatUah(amountUah) })}
                </>
              )}
            </Button>
            <Button variant="ghost" className="mt-1 w-full" onClick={close} disabled={busy}>
              {t("pay.cancel")}
            </Button>

            <details className="mt-3 text-sm">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold text-ink-muted">
                {t("pay.testCards")}
              </summary>
              <ul className="space-y-1 text-ink-muted">
                {TEST_CARDS.map((card) => (
                  <li key={card.number} className="flex justify-between gap-3">
                    <span className="tabular">{card.number}</span>
                    <span>{t(`pay.test.${card.key}`)}</span>
                  </li>
                ))}
              </ul>
            </details>
          </form>
        )}

        {step.name === "threeDs" && (
          <form onSubmit={(event) => void confirmThreeDs(event, step.card)} noValidate>
            <p className="eyebrow">{t("pay.threeDsEyebrow")}</p>
            <h2 id={titleId} className="mt-1 text-2xl font-extrabold">
              {t("pay.threeDsTitle")}
            </h2>
            <p className="mt-2 text-sm text-ink-muted">
              {t("pay.threeDsText", { last4: step.card.last4 })}
            </p>
            <label htmlFor={codeId} className="mb-1 mt-4 block text-sm font-semibold">
              {t("pay.threeDsCode")}
            </label>
            <input
              id={codeId}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              className={`${INPUT_CLASS} tabular tracking-[0.4em]`}
            />
            <p className="mt-1 text-xs text-ink-muted">
              {t("pay.threeDsHint", { code: THREE_DS_CODE })}
            </p>
            {codeWrong && (
              <p role="alert" className="mt-2 text-sm text-danger-text">
                {t("pay.threeDsWrong")}
              </p>
            )}
            <Button type="submit" className="mt-5 min-h-12 w-full text-base">
              {t("pay.threeDsConfirm")}
            </Button>
            <Button
              variant="ghost"
              className="mt-1 w-full"
              onClick={() => {
                setCode("");
                setStep({ name: "form" });
              }}
            >
              {t("pay.cancel")}
            </Button>
          </form>
        )}

        {step.name === "success" && (
          <div role="status" aria-live="polite" className="text-center">
            <span className="pay-check mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success-bg text-success-text">
              <Check aria-hidden="true" size={34} strokeWidth={3} />
            </span>
            <h2 id={titleId} className="mt-4 text-2xl font-extrabold">
              {t("pay.successTitle")}
            </h2>
            <p className="mt-1 text-3xl font-extrabold tabular">
              {formatUah(step.payment.amountUah)}
            </p>
            <dl className="mt-5 space-y-2 border-t border-line pt-4 text-left text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{t("pay.receipt.for")}</dt>
                <dd className="font-semibold">{what}</dd>
              </div>
              {step.payment.cardLast4 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">{t("pay.receipt.card")}</dt>
                  <dd className="font-semibold tabular">
                    {step.payment.cardBrand && step.payment.cardBrand !== "other"
                      ? `${BRAND_LABEL[step.payment.cardBrand as keyof typeof BRAND_LABEL]} `
                      : ""}
                    •••• {step.payment.cardLast4}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{t("pay.receipt.number")}</dt>
                <dd className="font-semibold tabular">{step.payment.receiptNo}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{t("pay.receipt.date")}</dt>
                <dd className="font-semibold tabular">{formatDateTime(step.payment.createdAt)}</dd>
              </div>
            </dl>
            <Button
              variant="secondary"
              className="mt-6 w-full"
              onClick={() => printReceipt(receiptHtml(step.payment, what, receiptLabels(t)))}
            >
              <Printer aria-hidden="true" size={16} />
              {t("pay.receiptPdf")}
            </Button>
            <Button className="mt-2 min-h-12 w-full text-base" onClick={close}>
              {t("pay.done")}
            </Button>
          </div>
        )}

        {step.name === "failed" && (
          <div role="alert" className="text-center">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-danger-bg text-danger-text">
              <TriangleAlert aria-hidden="true" size={30} />
            </span>
            <h2 id={titleId} className="mt-4 text-2xl font-extrabold">
              {t("pay.failedTitle")}
            </h2>
            <p className="mt-2 text-ink-muted">
              {step.reason.startsWith("errors.")
                ? t(step.reason)
                : t(`pay.reason.${step.reason}`, { defaultValue: t("pay.reason.other") })}
            </p>
            <Button
              className="mt-6 min-h-12 w-full text-base"
              onClick={() => setStep({ name: "form" })}
            >
              {t("pay.retry")}
            </Button>
            <Button variant="ghost" className="mt-1 w-full" onClick={close}>
              {t("pay.close")}
            </Button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
