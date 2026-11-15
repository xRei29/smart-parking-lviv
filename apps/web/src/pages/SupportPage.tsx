import { Clock, Mail, Phone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SUPPORT } from "../config";
import { buttonClass } from "../ui/Button";

/** `/support`: the hotline and how to appeal a fine (a phone call first, documents by e-mail). */
export function SupportPage() {
  const { t } = useTranslation();
  const steps = ["one", "two", "three"] as const;

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <p className="eyebrow">{t("support.eyebrow")}</p>
      <h1 className="mt-2 text-4xl font-extrabold tracking-tight">{t("support.title")}</h1>
      <p className="mt-3 max-w-xl text-lg text-ink-muted">{t("support.text")}</p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <div className="rounded-card border border-line bg-surface p-6">
          <p className="eyebrow flex items-center gap-2">
            <Phone aria-hidden="true" size={14} />
            {t("support.hotline")}
          </p>
          <a
            href={SUPPORT.phoneHref}
            className="mt-2 block font-display text-3xl font-extrabold tabular hover:text-accent"
          >
            {SUPPORT.phone}
          </a>
          <p className="mt-2 flex items-center gap-2 text-sm text-ink-muted">
            <Clock aria-hidden="true" size={14} />
            {SUPPORT.hours}
          </p>
          <p className="mt-1 text-sm text-ink-muted">{t("support.free")}</p>
          <a href={SUPPORT.phoneHref} className={buttonClass("primary", "mt-4 w-full sm:hidden")}>
            <Phone aria-hidden="true" size={18} />
            {t("support.call")}
          </a>
        </div>
        <div className="rounded-card border border-line bg-surface p-6">
          <p className="eyebrow flex items-center gap-2">
            <Mail aria-hidden="true" size={14} />
            {t("support.email")}
          </p>
          <a
            href={`mailto:${SUPPORT.email}`}
            className="mt-2 block break-all font-display text-xl font-extrabold hover:text-accent"
          >
            {SUPPORT.email}
          </a>
          <p className="mt-2 text-sm text-ink-muted">{t("support.emailText")}</p>
        </div>
      </div>

      <h2 className="mt-12 text-2xl font-bold">{t("support.howTitle")}</h2>
      <ol className="mt-5 space-y-5">
        {steps.map((step, index) => (
          <li key={step} className="flex gap-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-accent font-bold text-accent">
              {index + 1}
            </span>
            <div>
              <h3 className="font-bold">{t(`support.steps.${step}.title`)}</h3>
              <p className="text-ink-muted">
                {t(`support.steps.${step}.text`, { days: SUPPORT.answerDays })}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
