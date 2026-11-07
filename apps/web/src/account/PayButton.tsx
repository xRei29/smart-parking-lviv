import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatUah } from "../plan/format";
import { payTarget, type PayTarget } from "./accountApi";
import { errorKey } from "./errors";
import { PayAttempts } from "./payAttempt";

const DECLINED_TOKEN = "tok_declined";
/** Lives as long as the page: a retry after a network failure must reuse the same key. */
const attempts = new PayAttempts();

/** Pays a completed session. The demo checkbox sends a card that the fake gateway declines. */
export function PayButton({ target, amountUah }: { target: PayTarget; amountUah: number }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [declineDemo, setDeclineDemo] = useState(false);
  const cardToken = declineDemo ? DECLINED_TOKEN : undefined;
  const slot = `${target.kind}:${target.id}`;

  const pay = useMutation({
    mutationFn: () => payTarget(target, attempts.keyFor(slot, cardToken), cardToken),
    onSuccess: async () => {
      // A definite answer (paid or declined): the next attempt is a new payment.
      attempts.settle(slot, cardToken);
      await queryClient.invalidateQueries({ queryKey: ["sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["payments"] });
      await queryClient.invalidateQueries({ queryKey: ["fines"] });
    },
  });

  const declined = pay.data?.status === "FAILED";

  return (
    <div className="mt-2">
      <button
        type="button"
        disabled={pay.isPending}
        onClick={() => pay.mutate()}
        className="w-full rounded-card bg-accent px-4 font-semibold text-surface disabled:opacity-50"
      >
        {pay.isPending ? t("payments.paying") : t("payments.pay", { amount: formatUah(amountUah) })}
      </button>
      <label className="mt-1 flex min-h-11 items-center gap-2 text-xs text-ink-muted">
        <input
          type="checkbox"
          checked={declineDemo}
          onChange={(event) => setDeclineDemo(event.target.checked)}
          className="h-4 w-4"
        />
        {t("payments.declinedDemo")}
      </label>
      {declined && (
        <p role="alert" className="text-sm text-warning-text">
          {t("payments.declined")}
        </p>
      )}
      {pay.isError && (
        <p role="alert" className="text-sm text-warning-text">
          {t(errorKey(pay.error))}
        </p>
      )}
      <p className="text-xs text-ink-muted">{t("payments.demoNote")}</p>
    </div>
  );
}
