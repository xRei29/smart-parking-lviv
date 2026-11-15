import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Volume2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { RoleGate } from "../account/RoleGate";
import { errorKey } from "../account/errors";
import { formatDateTime, formatTime } from "../account/format";
import type { SiteFeature } from "../api";
import { formatUah } from "../plan/format";
import { ExpiredCars } from "./ExpiredCars";
import { checkPlate, issueFine, type CheckResult, type IssuedFine } from "./staffApi";
import { verdictView } from "./verdict";

function InspectorContent({ site }: { site: SiteFeature | null }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const plateId = useId();
  const noteId = useId();
  const [plate, setPlate] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<CheckResult | null>(null);
  const [issued, setIssued] = useState<IssuedFine | null>(null);
  const [confirming, setConfirming] = useState(false);
  const siteId = site?.properties.id ?? null;
  const verdictRef = useRef<HTMLElement>(null);

  const reset = () => {
    setResult(null);
    setIssued(null);
    setConfirming(false);
  };

  // A verdict belongs to the site it was made for: choosing another site clears it.
  useEffect(reset, [siteId]);

  const check = useMutation({
    // a plate picked from the list is checked at once, before the field state is updated
    mutationFn: (picked?: string) => checkPlate((picked ?? plate).trim(), siteId),
    onMutate: reset,
    onSuccess: setResult,
  });

  const fine = useMutation({
    mutationFn: () => {
      if (!result?.site) throw new Error("no site");
      return issueFine({
        plate: result.plate,
        siteId: result.site.id,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
    },
    onSuccess: (created) => {
      setIssued(created);
      setConfirming(false);
      setNote("");
      void queryClient.invalidateQueries({ queryKey: ["inspector", "expired"] });
    },
  });

  // On a phone the verdict is below the form: bring it into view when it arrives.
  useEffect(() => {
    if (result) verdictRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [result]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (plate.trim()) check.mutate(undefined);
  };

  const view = result ? verdictView(result.verdict) : null;
  const canFine = result?.verdict === "NOT_PAID" && result.site !== null && !issued;

  return (
    <>
      <h1 className="mb-3 text-3xl font-extrabold tracking-tight">{t("inspector.title")}</h1>

      <p className="mb-2 text-sm">
        {site ? t("inspector.siteChosen", { name: site.properties.name }) : t("inspector.noSite")}
      </p>

      {siteId !== null && (
        <ExpiredCars
          siteId={siteId}
          onPick={(picked) => {
            setPlate(picked);
            check.mutate(picked);
          }}
        />
      )}

      <form onSubmit={submit} className="mt-4">
        <label htmlFor={plateId} className="mb-1 block text-sm font-semibold">
          {t("inspector.plate")}
        </label>
        <input
          id={plateId}
          value={plate}
          onChange={(event) => {
            setPlate(event.target.value);
            reset();
          }}
          placeholder={t("inspector.platePlaceholder")}
          autoComplete="off"
          autoCapitalize="characters"
          maxLength={20}
          className="min-h-14 w-full rounded-card border border-line bg-surface px-3 text-2xl font-bold uppercase tracking-wide text-ink"
        />
        {check.isError && (
          <p role="alert" className="mt-1 text-sm text-warning-text">
            {t(errorKey(check.error))}
          </p>
        )}
        <button
          type="submit"
          disabled={check.isPending || !plate.trim()}
          className="mt-2 w-full rounded-card bg-accent px-4 font-semibold text-surface disabled:opacity-50"
        >
          {check.isPending ? t("inspector.checking") : t("inspector.check")}
        </button>
      </form>

      {result && view && (
        <section ref={verdictRef} aria-label={t("inspector.title")} className="mt-4">
          <div
            role="status"
            aria-live="polite"
            className={`rounded-card p-4 text-center ${view.tone}`}
          >
            <p aria-hidden="true" className="text-5xl font-bold leading-none">
              {view.icon}
            </p>
            <p className="mt-1 text-2xl font-bold">{t(view.textKey)}</p>
            {"speechSynthesis" in window && (
              <button
                type="button"
                onClick={() => {
                  const speech = new SpeechSynthesisUtterance(
                    `${t(view.textKey)}. ${result.plate.split("").join(" ")}`,
                  );
                  speech.lang = i18n.language === "en" ? "en-US" : "uk-UA";
                  window.speechSynthesis.cancel();
                  window.speechSynthesis.speak(speech);
                }}
                className="mt-1 inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline"
              >
                <Volume2 aria-hidden="true" size={16} />
                {t("a11y.speak")}
              </button>
            )}
            <p className="mt-1 text-lg font-semibold tracking-wide">{result.plate}</p>
            {result.site && <p className="text-sm">{result.site.name}</p>}
          </div>

          <ul className="mt-3 space-y-1 text-sm">
            <li>
              {result.vehicleRegistered ? t("inspector.registered") : t("inspector.notRegistered")}
            </li>
            <li>{t("inspector.unpaidFines", { n: result.unpaidFines })}</li>
            <li>{t("inspector.priorFines", { n: result.priorFines })}</li>
            {result.verdict === "NOT_PAID" && (
              <li className="font-semibold">
                {t("inspector.nextFine", {
                  amount: formatUah(result.nextFineUah),
                  n: result.priorFines + 1,
                })}
              </li>
            )}
            <li>
              {result.activeSessions.length === 0
                ? t("inspector.noSessions")
                : `${t("inspector.sessions")}: ${result.activeSessions
                    .map((s) => `${s.siteName} (${formatTime(s.startedAt)})`)
                    .join(", ")}`}
            </li>
            <li className="text-xs text-ink-muted">
              {t("inspector.checkedAt", { time: formatDateTime(result.checkedAt) })}
            </li>
          </ul>

          {result.verdict === "NOT_PAID" && !issued && (
            <div className="mt-3 rounded-card border border-line p-3">
              <h3 className="text-sm font-semibold">{t("inspector.fineTitle")}</h3>
              {!canFine ? (
                <p className="text-sm text-ink-muted">{t("inspector.fineNeedsSite")}</p>
              ) : (
                <>
                  <label htmlFor={noteId} className="mt-1 block text-xs text-ink-muted">
                    {t("inspector.fineNote")}
                  </label>
                  <input
                    id={noteId}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={300}
                    className="min-h-11 w-full rounded-card border border-line bg-surface px-3 text-base text-ink"
                  />
                  {fine.isError && (
                    <p role="alert" className="mt-1 text-sm text-warning-text">
                      {t(errorKey(fine.error))}
                    </p>
                  )}
                  {confirming ? (
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        disabled={fine.isPending}
                        onClick={() => fine.mutate()}
                        className="flex-1 rounded-card bg-danger-text px-4 font-semibold text-danger-bg disabled:opacity-50"
                      >
                        {fine.isPending
                          ? t("inspector.fineIssuing")
                          : t("inspector.fineConfirm", { amount: formatUah(result.nextFineUah) })}
                      </button>
                      <button
                        type="button"
                        disabled={fine.isPending}
                        onClick={() => setConfirming(false)}
                        className="rounded-card border border-line px-4"
                      >
                        {t("inspector.fineCancel")}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirming(true)}
                      className="mt-2 w-full rounded-card border-2 border-danger-text px-4 font-semibold text-danger-text"
                    >
                      {t("inspector.fineIssue")}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {issued && (
            <p
              role="status"
              className="mt-3 rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text"
            >
              {t("inspector.fineDone", {
                id: issued.id,
                amount: formatUah(issued.amountUah),
                plate: issued.plate,
              })}
              <br />
              {t("inspector.fineDue", { date: formatDateTime(issued.dueAt).slice(0, 10) })}
            </p>
          )}
        </section>
      )}
    </>
  );
}

/** `/inspector`: check a plate (large verdict) and write a fine. Only for the inspector role. */
export function InspectorPage({ site }: { site: SiteFeature | null }) {
  return (
    <RoleGate role="inspector">
      <InspectorContent site={site} />
    </RoleGate>
  );
}
