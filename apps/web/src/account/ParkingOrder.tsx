import { useMutation, useQuery } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router";
import {
  MAX_MIN,
  MIN_MIN,
  QUICK_HOURS,
  STEP_MIN,
  nextPaidStart,
  paidStartText,
  parseSchedule,
  untilEndOfDay,
} from "@smart-parking/shared";
import { fetchSite } from "../api";
import { formatDuration, formatUah } from "../plan/format";
import { Button, buttonClass } from "../ui/Button";
import { createOrder, extendSession, fetchQuote, type Order } from "./accountApi";
import { errorKey } from "./errors";
import { formatTime } from "./format";
import { PaymentDialog } from "./PaymentDialog";
import { useMe } from "./useAuth";

interface Props {
  siteId: number;
  /** Set to buy more time for a running session; the new time starts at `from`. */
  extend?: { sessionId: number; from: Date };
  /** Called after the payment succeeded and its window was closed. */
  onPaid?: () => void;
}

/**
 * "How long do you need?": the driver picks the time, sees the price, pays, and only then the
 * parking starts (or goes on). The price is always the server's.
 */
export function ParkingOrder({ siteId, extend, onPaid }: Props) {
  const { t } = useTranslation();
  const me = useMe();
  const location = useLocation();
  const navigate = useNavigate();
  const [duration, setDuration] = useState(60);
  const [order, setOrder] = useState<Order | null>(null);
  const from = extend?.from;

  const quote = useQuery({
    queryKey: ["quote", siteId, duration, from?.getTime() ?? "now"],
    queryFn: () => fetchQuote(siteId, duration, from),
    enabled: Boolean(me.data),
    staleTime: 30_000,
  });

  // The site's schedule tells when paying starts again ("free now until 08:00").
  const site = useQuery({
    queryKey: ["site", siteId],
    queryFn: () => fetchSite(siteId),
    staleTime: 60_000,
  });

  const make = useMutation({
    mutationFn: () =>
      extend ? extendSession(extend.sessionId, duration) : createOrder(siteId, duration),
    onSuccess: setOrder,
  });

  // A visitor sees the same choice, but has to sign in before paying.
  const maxStay = quote.data?.quote.maxStayMin ?? null;
  const longest = extend ? MAX_MIN : Math.min(MAX_MIN, maxStay ?? MAX_MIN);
  const fee = quote.data?.quote.feeUah ?? null;
  const start = from ?? new Date();
  const until = new Date(start.getTime() + duration * 60_000);
  const step = (delta: number) =>
    setDuration((current) => Math.min(longest, Math.max(MIN_MIN, current + delta)));
  const endOfDay = untilEndOfDay(start, longest);
  const quick = [
    ...QUICK_HOURS.map((hours) => ({
      key: String(hours),
      minutes: hours * 60,
      label: t("units.hour", { n: hours }),
    })),
    {
      key: "endOfDay",
      minutes: endOfDay.minutes,
      label: endOfDay.whole
        ? t("order.endOfDay")
        : t("order.longest", { time: formatDuration(endOfDay.minutes) }),
    },
  ];
  const free = fee === 0;
  const schedule = parseSchedule(site.data?.properties.scheduleText);
  const paidFrom = free && schedule ? nextPaidStart(schedule, start) : null;
  const freeText = paidFrom
    ? t("order.freeUntil", { time: paidStartText(paidFrom, start, t) })
    : t("order.freeNow");

  const label = extend
    ? t("order.extendPay", { amount: fee === null ? "…" : formatUah(fee) })
    : t("order.pay", { amount: fee === null ? "…" : formatUah(fee) });

  return (
    <section aria-label={t("order.title")} className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">{extend ? t("order.extendTitle") : t("order.title")}</p>
        <p className="text-sm text-ink-muted tabular">
          {t("order.until", { time: formatTime(until.toISOString()) })}
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 rounded-control border border-line-strong bg-surface-muted p-1">
        <button
          type="button"
          aria-label={t("order.less")}
          disabled={duration <= MIN_MIN}
          onClick={() => step(-STEP_MIN)}
          className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface disabled:opacity-40"
        >
          <Minus aria-hidden="true" size={18} />
        </button>
        <output aria-live="polite" className="font-display text-xl font-extrabold tabular">
          {formatDuration(duration)}
        </output>
        <button
          type="button"
          aria-label={t("order.more")}
          disabled={duration >= longest}
          onClick={() => step(STEP_MIN)}
          className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface disabled:opacity-40"
        >
          <Plus aria-hidden="true" size={18} />
        </button>
      </div>

      <div role="group" aria-label={t("order.quick")} className="grid grid-cols-3 gap-2">
        {quick.map((option, index) => {
          // "Until end of day" is marked only when no hour button has the same time.
          const active =
            duration === option.minutes &&
            quick.findIndex((other) => other.minutes === option.minutes) === index;
          return (
            <button
              key={option.key}
              type="button"
              aria-pressed={active}
              disabled={option.minutes > longest}
              onClick={() => setDuration(option.minutes)}
              className={`min-h-10 rounded-control border text-sm font-semibold disabled:opacity-40 ${
                active
                  ? "border-accent bg-accent-soft text-ink"
                  : "border-line-strong text-ink-muted hover:text-ink"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {maxStay !== null && !extend && (
        <p className="text-xs text-ink-muted">
          {t("order.maxStay", { time: formatDuration(maxStay) })}
        </p>
      )}

      {!me.data ? (
        <Link
          to={`/login?next=${encodeURIComponent(location.pathname)}`}
          className={buttonClass("primary", "min-h-12 w-full text-base")}
        >
          {t("order.loginToPay")}
        </Link>
      ) : (
        <>
          <p role="status" aria-live="polite" className="text-sm text-ink-muted empty:hidden">
            {quote.isPending && t("account.loading")}
            {quote.isError && t("errors.generic")}
          </p>
          {free ? (
            // Nothing to pay for this time (night, weekend): say so instead of a "Pay 0 UAH" button.
            <div role="status" className="space-y-1 rounded-control bg-accent-soft p-3">
              <p className="font-semibold text-ink">{freeText}</p>
              <p className="text-sm text-ink-muted">{t("order.freeLonger")}</p>
            </div>
          ) : (
            <Button
              className="min-h-12 w-full text-base"
              disabled={make.isPending || fee === null || fee <= 0}
              onClick={() => make.mutate()}
            >
              {make.isPending ? t("order.preparing") : label}
            </Button>
          )}
          {make.isError && (
            <p role="alert" className="text-sm text-warning-text">
              {t(errorKey(make.error))}
            </p>
          )}
          {quote.data && fee !== null && fee > 0 && (
            <p className="text-xs text-ink-muted">{t("order.noRefund")}</p>
          )}
        </>
      )}

      {order && (
        <PaymentDialog
          target={{ kind: "order", id: order.id }}
          amountUah={order.amountUah}
          label={t("order.paymentFor", {
            site: order.site.name,
            duration: formatDuration(order.durationMin),
          })}
          onClose={() => setOrder(null)}
          onPaid={() => {
            if (onPaid) onPaid();
            else void navigate("/app/session");
          }}
        />
      )}
    </section>
  );
}
