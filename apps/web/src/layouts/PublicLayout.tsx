import { useTranslation } from "react-i18next";
import { Link, Outlet } from "react-router";
import { SUPPORT } from "../config";
import { HOME } from "./nav";
import { useMe } from "../account/useAuth";
import { ThemeToggle } from "../theme/ThemeToggle";
import { LanguageToggle } from "./LanguageToggle";
import { buttonClass } from "../ui/Button";
import { Logo } from "./Logo";

/** The frame of the start page: a light header with the sign-in buttons and a footer. */
export function PublicLayout() {
  const { t } = useTranslation();
  const me = useMe();

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
          <Logo compact />
          <div className="ml-auto flex items-center gap-2">
            <LanguageToggle />
            <ThemeToggle />
            {me.data ? (
              <Link to={HOME[me.data.role]} className={buttonClass("primary")}>
                {t("landing.ctaCabinet")}
              </Link>
            ) : (
              <>
                <Link to="/login" className={buttonClass("primary", "px-3 sm:hidden")}>
                  {t("nav.login")}
                </Link>
                <div className="hidden items-center gap-2 sm:flex">
                  <Link to="/login" className={buttonClass("ghost")}>
                    {t("nav.login")}
                  </Link>
                  <Link to="/register" className={buttonClass("primary")}>
                    {t("nav.register")}
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 text-sm text-ink-muted">
          <p>© Smart Parking Lviv</p>
          <div className="flex flex-wrap items-center gap-x-6">
            <Link
              to="/support"
              className="inline-flex min-h-11 items-center font-semibold hover:text-ink"
            >
              {t("nav.support")}
            </Link>
            <a
              href={SUPPORT.phoneHref}
              className="inline-flex min-h-11 items-center font-semibold tabular hover:text-ink"
            >
              {SUPPORT.phone}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
