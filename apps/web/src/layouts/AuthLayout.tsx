import { ArrowLeft, MapPin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, Outlet } from "react-router";
import { ThemeToggle } from "../theme/ThemeToggle";
import { LanguageToggle } from "./LanguageToggle";
import { Logo } from "./Logo";

/** Sign-in and registration: the form on the left, a calm illustration on the right (wide screens). */
export function AuthLayout() {
  const { t } = useTranslation();
  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col px-4 py-4 sm:px-8">
        <div className="flex items-center justify-between gap-3">
          <Logo />
          <div className="flex items-center gap-2">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-8">
          <Outlet />
        </main>
        <Link
          to="/"
          className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-medium text-ink-muted hover:text-ink"
        >
          <ArrowLeft aria-hidden="true" size={16} />
          {t("auth.back")}
        </Link>
      </div>

      <aside
        aria-hidden="true"
        className="relative hidden overflow-hidden bg-accent text-accent-ink lg:flex lg:flex-col lg:justify-center lg:p-16"
      >
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full opacity-20"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
              <path d="M48 0H0V48" fill="none" stroke="currentColor" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid)" />
        </svg>
        <div className="relative max-w-md">
          <span className="mb-6 flex h-14 w-14 items-center justify-center rounded-card bg-accent-ink/15">
            <MapPin size={28} />
          </span>
          <p className="text-4xl font-extrabold leading-tight tracking-tight">
            {t("auth.sideTitle")}
          </p>
          <p className="mt-4 text-lg opacity-90">{t("auth.sideText")}</p>
        </div>
      </aside>
    </div>
  );
}
