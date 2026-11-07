import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { formatDuration, formatUah } from "../plan/format";
import {
  fetchActiveSessions,
  fetchSessionHistory,
  stopSession,
  type ParkingSession,
} from "./accountApi";
import { errorKey } from "./errors";
import { formatClock, formatDateTime, formatTime } from "./format";
import { LoginGate } from "./LoginGate";
import { PayButton } from "./PayButton";
import { useNow } from "./useNow";

/** The fee shown on screen is refreshed from the server this often while a session is running. */
const REFRESH_MS = 30_000;

function Intervals({ session }: { session: ParkingSession }) {
  const { t } = useTranslation();
  return (
    <details className="mt-2 text-sm">
      <summary className="min-h-11 cursor-pointer py-2 font-medium">
        {t("session.breakdown")}
      </summary>
      <ul className="space-y-1">
        {session.quote.intervals.map((interval) => (
          <li key={interval.from} className="flex justify-between gap-2">
            <span>
              {formatTime(interval.from)}–{formatTime(interval.to)}
            </span>
            <span className={interval.paid ? "font-medium" : "text-ink-muted"}>
              {interval.paid ? t("session.intervalPaid") : t("session.intervalFree")}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line py-1.5 text-sm last:border-0">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

function ActiveSessionCard({ session }: { session: ParkingSession }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const now = useNow();
  const stop = useMutation({
    mutationFn: () => stopSession(session.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
  });
  const { quote } = session;

  return (
    <article
      aria-label={t("session.title")}
      className="rounded-card border-2 border-accent bg-surface-muted p-3"
    >
      <p className="text-3xl font-bold tabular-nums" aria-label={t("session.elapsed")}>
        {formatClock(now - Date.parse(session.startedAt))}
      </p>
      <p className="text-2xl font-bold">{formatUah(quote.feeUah)}</p>
      <p className="text-xs text-ink-muted">
        {t("session.paidTime", {
          paid: formatDuration(quote.paidMinutes),
          billed: formatDuration(quote.billedMinutes),
          step: quote.billingStepMin,
        })}
        . {t("session.liveHint")}
      </p>
      <dl className="mt-2">
        <Row label={t("session.vehicle")}>{session.plate}</Row>
        <Row label={t("session.site")}>{session.site.name}</Row>
        <Row label={t("session.startedAt")}>{formatDateTime(session.startedAt)}</Row>
      </dl>
      <Intervals session={session} />
      {stop.isError && (
        <p role="alert" className="mt-1 text-sm text-warning-text">
          {t(errorKey(stop.error))}
        </p>
      )}
      <button
        type="button"
        disabled={stop.isPending}
        onClick={() => stop.mutate()}
        className="mt-2 w-full rounded-card bg-accent px-4 font-semibold text-surface disabled:opacity-50"
      >
        {stop.isPending ? t("session.stopping") : t("session.stop")}
      </button>
    </article>
  );
}

function HistoryItem({ session }: { session: ParkingSession }) {
  const { t } = useTranslation();
  const toPay = session.feeUah > 0 && !session.paid;
  let status = t("session.free");
  if (session.feeUah > 0) status = session.paid ? t("session.paid") : t("session.unpaid");

  return (
    <li className="rounded-card border border-line p-3">
      <p className="flex justify-between gap-2 text-sm font-semibold">
        <span>{session.site.name}</span>
        <span>{formatUah(session.feeUah)}</span>
      </p>
      <p className="text-xs text-ink-muted">
        {session.plate} · {formatDateTime(session.startedAt)}–
        {session.stoppedAt ? formatTime(session.stoppedAt) : ""} · {status}
      </p>
      <Intervals session={session} />
      {toPay && (
        <PayButton target={{ kind: "session", id: session.id }} amountUah={session.feeUah} />
      )}
    </li>
  );
}

function SessionContent() {
  const { t } = useTranslation();
  const active = useQuery({
    queryKey: ["sessions", "active"],
    queryFn: fetchActiveSessions,
    refetchInterval: REFRESH_MS,
  });
  const history = useQuery({ queryKey: ["sessions", "history"], queryFn: fetchSessionHistory });

  if (active.isPending || history.isPending) {
    return <p className="text-sm text-ink-muted">{t("account.loading")}</p>;
  }
  if (active.isError || history.isError) {
    return (
      <div role="alert" className="rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
        <p>{t("account.loadError")}</p>
        <button
          type="button"
          onClick={() => {
            void active.refetch();
            void history.refetch();
          }}
          className="mt-2 rounded-card border border-line px-4 font-medium"
        >
          {t("account.retry")}
        </button>
      </div>
    );
  }

  return (
    <>
      <h2 className="mb-2 text-sm font-semibold">{t("session.title")}</h2>
      {active.data.length === 0 ? (
        <p className="mb-3 text-sm text-ink-muted">{t("session.none")}</p>
      ) : (
        <div className="mb-3 space-y-3">
          {active.data.map((session) => (
            <ActiveSessionCard key={session.id} session={session} />
          ))}
        </div>
      )}

      <h2 className="mb-2 mt-4 text-sm font-semibold">{t("session.history")}</h2>
      {history.data.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("session.noHistory")}</p>
      ) : (
        <ul className="space-y-2">
          {history.data.map((session) => (
            <HistoryItem key={session.id} session={session} />
          ))}
        </ul>
      )}
    </>
  );
}

export function SessionPage() {
  return (
    <LoginGate>
      <SessionContent />
    </LoginGate>
  );
}
