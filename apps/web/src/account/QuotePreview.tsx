import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDuration, formatUah } from "../plan/format";
import { fetchQuote } from "./accountApi";
import { useMe } from "./useAuth";

const DURATIONS_MIN = [30, 60, 120, 240];

/** "How much will it cost": the fee for a stay of the chosen length if it starts now. */
export function QuotePreview({ siteId }: { siteId: number }) {
  const { t } = useTranslation();
  const me = useMe();
  const [duration, setDuration] = useState(60);

  const quote = useQuery({
    queryKey: ["quote", siteId, duration],
    queryFn: () => fetchQuote(siteId, duration),
    enabled: Boolean(me.data),
    staleTime: 60_000,
  });

  // The quote is a driver's endpoint: without a sign-in there is nothing to show here.
  if (!me.data) return null;

  return (
    <section aria-label={t("session.quoteTitle")} className="mt-3 border-t border-line pt-2">
      <h3 className="text-sm font-semibold">{t("session.quoteTitle")}</h3>
      <div
        role="group"
        aria-label={t("session.quoteDuration")}
        className="my-1 flex flex-wrap gap-2"
      >
        {DURATIONS_MIN.map((minutes) => (
          <button
            key={minutes}
            type="button"
            aria-pressed={duration === minutes}
            onClick={() => setDuration(minutes)}
            className={`rounded-card border px-3 text-sm ${
              duration === minutes ? "border-accent bg-accent text-surface" : "border-line"
            }`}
          >
            {formatDuration(minutes)}
          </button>
        ))}
      </div>
      <p role="status" aria-live="polite" className="text-sm">
        {quote.isPending && t("account.loading")}
        {quote.isError && t("errors.generic")}
        {quote.data &&
          (quote.data.quote.feeUah === 0
            ? t("session.quoteFreeNow")
            : t("session.quoteResult", {
                fee: formatUah(quote.data.quote.feeUah),
                duration: formatDuration(duration),
              }))}
      </p>
    </section>
  );
}
