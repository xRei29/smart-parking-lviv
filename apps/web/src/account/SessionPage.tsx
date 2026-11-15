import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDuration, formatUah } from "../plan/format";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import {
  fetchActiveSessions,
  fetchSessionHistory,
  stopSession,
  type ParkingSession,
} from "./accountApi";
import { errorKey } from "./errors";
import { formatClock, formatDateTime, formatTime } from "./format";
import { LoginGate } from "./LoginGate";
import { ParkingOrder } from "./ParkingOrder";
import { useNow } from "./useNow";

/** The list is refreshed from the server this often while a session is running. */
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
    <div className="flex justify-between gap-3 border-b border-line py-2 text-sm last:border-0">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-semibold">{children}</dd>
    </div>
  );
}

function ActiveSessionCard({ session }: { session: ParkingSession }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const now = useNow();
  const [confirming, setConfirming] = useState(false);
  const stop = useMutation({
    mutationFn: () => stopSession(session.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
  });

  const startedAt = Date.parse(session.startedAt);
  const paidUntil = Date.parse(session.paidUntil);
  const left = paidUntil - now;
  const expired = left <= 0;
  // how much of the bought time is used up
  const used = Math.min(1, Math.max(0, (now - startedAt) / Math.max(1, paidUntil - startedAt)));

  return (
    <Card
      aria-label={t("session.title")}
      className={expired ? "border-danger-text" : "border-accent"}
    >
      {expired ? (
        <div role="alert">
          <p className="eyebrow text-danger-text">{t("session.expiredEyebrow")}</p>
          <p className="mt-1 text-3xl font-extrabold tracking-tight">{t("session.expiredTitle")}</p>
          <p className="mt-1 text-sm text-ink-muted">
            {t("session.expiredText", { time: formatTime(session.paidUntil) })}
          </p>
        </div>
      ) : (
        <div>
          <p className="eyebrow">{t("session.leftEyebrow")}</p>
          <p
            className="mt-1 font-display text-5xl font-extrabold tabular"
            aria-label={t("session.left")}
          >
            {formatClock(left)}
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            {t("session.paidUntil", { time: formatTime(session.paidUntil) })}
          </p>
        </div>
      )}
      <div
        role="img"
        aria-label={t("session.progress", { percent: Math.round(used * 100) })}
        className="mt-4 h-1.5 overflow-hidden rounded-full bg-line"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-1000 ${
            expired ? "bg-danger-text" : "bg-accent"
          }`}
          style={{ width: `${used * 100}%` }}
        />
      </div>

      <dl className="mt-4">
        <Row label={t("session.vehicle")}>{session.plate}</Row>
        <Row label={t("session.site")}>{session.site.name}</Row>
        <Row label={t("session.startedAt")}>{formatDateTime(session.startedAt)}</Row>
        <Row label={t("session.paidTotal")}>{formatUah(session.feeUah)}</Row>
      </dl>
      <Intervals session={session} />

      <div className="mt-4 border-t border-line pt-4">
        <ParkingOrder
          siteId={session.site.id}
          extend={{ sessionId: session.id, from: new Date(Math.max(paidUntil, now)) }}
          onPaid={() => void queryClient.invalidateQueries({ queryKey: ["sessions"] })}
        />
      </div>

      <div className="mt-4 border-t border-line pt-4">
        {confirming ? (
          <div>
            <p className="text-sm text-ink-muted">{t("session.stopWarning")}</p>
            <div className="mt-2 flex gap-2">
              <Button
                variant="danger"
                className="flex-1"
                disabled={stop.isPending}
                onClick={() => stop.mutate()}
              >
                {stop.isPending ? t("session.stopping") : t("session.stopConfirm")}
              </Button>
              <Button
                variant="secondary"
                disabled={stop.isPending}
                onClick={() => setConfirming(false)}
              >
                {t("pay.cancel")}
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="secondary" className="w-full" onClick={() => setConfirming(true)}>
            {t("session.stop")}
          </Button>
        )}
        {stop.isError && <Alert className="mt-2">{t(errorKey(stop.error))}</Alert>}
      </div>
    </Card>
  );
}

function HistoryItem({ session }: { session: ParkingSession }) {
  const { t } = useTranslation();
  return (
    <li className="rounded-card border border-line bg-surface p-4">
      <p className="flex justify-between gap-2 font-semibold">
        <span>{session.site.name}</span>
        <span className="tabular">{formatUah(session.feeUah)}</span>
      </p>
      <p className="text-sm text-ink-muted">
        {session.plate} · {formatDateTime(session.startedAt)}–
        {session.stoppedAt ? formatTime(session.stoppedAt) : ""} ·{" "}
        {t("session.boughtTime", {
          time: formatDuration(
            (Date.parse(session.paidUntil) - Date.parse(session.startedAt)) / 60_000,
          ),
        })}
      </p>
      <Intervals session={session} />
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
    <div className="space-y-4">
      <h2 className="eyebrow">{t("session.title")}</h2>
      {active.data.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("session.none")}</p>
      ) : (
        <div className="space-y-3">
          {active.data.map((session) => (
            <ActiveSessionCard key={session.id} session={session} />
          ))}
        </div>
      )}

      <h2 className="eyebrow pt-2">{t("session.history")}</h2>
      {history.data.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("session.noHistory")}</p>
      ) : (
        <ul className="space-y-2">
          {history.data.map((session) => (
            <HistoryItem key={session.id} session={session} />
          ))}
        </ul>
      )}
    </div>
  );
}

export function SessionPage() {
  return (
    <LoginGate>
      <SessionContent />
    </LoginGate>
  );
}
