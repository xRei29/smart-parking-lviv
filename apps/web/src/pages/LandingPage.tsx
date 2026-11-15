import {
  CreditCard,
  MapPinned,
  Route,
  ScanSearch,
  Settings2,
  ShieldCheck,
  Sparkles,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { buttonClass } from "../ui/Button";
import { Card } from "../ui/Card";

const STEPS = ["one", "two", "three"] as const;

const FEATURES: { key: "smart" | "tariff" | "pay" | "fines"; icon: LucideIcon }[] = [
  { key: "smart", icon: Sparkles },
  { key: "tariff", icon: Wallet },
  { key: "pay", icon: CreditCard },
  { key: "fines", icon: ShieldCheck },
];

const ROLES: { key: "driver" | "inspector" | "admin"; icon: LucideIcon }[] = [
  { key: "driver", icon: Route },
  { key: "inspector", icon: ScanSearch },
  { key: "admin", icon: Settings2 },
];

/** A decorative "map" with a route and pins; it moves a little unless motion is reduced. */
function HeroArt() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 480 360"
      className="h-auto w-full max-w-lg drop-shadow-xl"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width="480" height="360" rx="28" className="fill-surface-sunken" />
      <g className="stroke-line-strong" strokeWidth="14" strokeLinecap="round" fill="none">
        <path d="M-10 90 L490 130" />
        <path d="M60 -10 L120 370" />
        <path d="M-10 250 L490 215" />
        <path d="M330 -10 L380 370" />
      </g>
      <g className="stroke-surface" strokeWidth="8" strokeLinecap="round" fill="none">
        <path d="M-10 90 L490 130" />
        <path d="M60 -10 L120 370" />
        <path d="M-10 250 L490 215" />
        <path d="M330 -10 L380 370" />
      </g>
      <path
        d="M96 232 C 160 200, 200 150, 262 126 S 340 70, 372 80"
        className="route-dash stroke-accent"
        strokeWidth="5"
        strokeDasharray="2 12"
        strokeLinecap="round"
        fill="none"
      />
      <g transform="translate(96 232)">
        <circle r="12" className="fill-accent" />
        <circle r="5" className="fill-accent-ink" />
      </g>
      <g className="pin-bob" transform="translate(372 74)">
        <path d="M0 0 C -22 -26, -22 -58, 0 -58 C 22 -58, 22 -26, 0 0 Z" className="fill-accent" />
        <text
          x="0"
          y="-30"
          textAnchor="middle"
          className="fill-accent-ink"
          fontSize="26"
          fontWeight="800"
        >
          P
        </text>
      </g>
      <g transform="translate(262 126)">
        <rect x="-40" y="-40" width="80" height="26" rx="13" className="fill-surface" />
        <text x="0" y="-22" textAnchor="middle" className="fill-ink" fontSize="13" fontWeight="700">
          12 грн/год
        </text>
      </g>
    </svg>
  );
}

/** `/`: what the service is, how it works, and where to start. */
export function LandingPage() {
  const { t } = useTranslation();

  return (
    <>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 md:grid-cols-2 md:py-20">
        <div>
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight md:text-5xl">
            {t("landing.heroTitle")}
          </h1>
          <p className="mt-4 max-w-xl text-lg text-ink-muted">{t("landing.heroText")}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/map" className={buttonClass("primary", "min-h-12 px-6 text-base")}>
              <MapPinned aria-hidden="true" size={20} />
              {t("landing.ctaFind")}
            </Link>
            <Link to="/register" className={buttonClass("secondary", "min-h-12 px-6 text-base")}>
              {t("landing.ctaStart")}
            </Link>
          </div>
        </div>
        <div className="flex justify-center">
          <HeroArt />
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-2xl font-bold tracking-tight">{t("landing.howTitle")}</h2>
          <ol className="mt-8 grid gap-6 md:grid-cols-3">
            {STEPS.map((step, index) => (
              <li key={step} className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-lg font-bold text-accent-ink">
                  {index + 1}
                </span>
                <div>
                  <h3 className="font-bold">{t(`landing.steps.${step}.title`)}</h3>
                  <p className="mt-1 text-ink-muted">{t(`landing.steps.${step}.text`)}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="text-2xl font-bold tracking-tight">{t("landing.featuresTitle")}</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ key, icon: Icon }) => (
            <Card key={key} className="transition-transform duration-200 hover:-translate-y-1">
              <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-control bg-accent-soft text-accent">
                <Icon aria-hidden="true" size={22} />
              </span>
              <h3 className="font-bold">{t(`landing.features.${key}.title`)}</h3>
              <p className="mt-1 text-sm text-ink-muted">{t(`landing.features.${key}.text`)}</p>
            </Card>
          ))}
        </div>
      </section>

      <section className="border-t border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-2xl font-bold tracking-tight">{t("landing.rolesTitle")}</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {ROLES.map(({ key, icon: Icon }) => (
              <div key={key} className="flex gap-4 rounded-card bg-surface-muted p-5">
                <Icon aria-hidden="true" className="mt-0.5 shrink-0 text-accent" size={24} />
                <div>
                  <h3 className="font-bold">{t(`landing.roles.${key}.title`)}</h3>
                  <p className="mt-1 text-sm text-ink-muted">{t(`landing.roles.${key}.text`)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
