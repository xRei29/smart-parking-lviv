import { useTranslation } from "react-i18next";
import { NavLink, Outlet } from "react-router";
import { useMe } from "../account/useAuth";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { ThemeToggle } from "../theme/ThemeToggle";
import { LanguageToggle } from "./LanguageToggle";
import { NotificationBell } from "./NotificationBell";
import { Logo } from "./Logo";
import { navItems } from "./nav";
import { UserMenu } from "./UserMenu";

/**
 * The frame of every signed-in page (and of the map for visitors): a top bar with the menu on
 * a computer, and a bottom tab bar on a phone.
 */
export function AppShell() {
  const { t } = useTranslation();
  const me = useMe();
  const isDesktop = useIsDesktop();
  const items = navItems(me.data?.role);

  return (
    <div className="flex h-dvh flex-col bg-canvas">
      <a href="#main" className="skip-link">
        {t("a11y.skip")}
      </a>
      <header className="z-30 flex h-16 shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
        <Logo compact />
        {isDesktop && (
          <nav aria-label={t("nav.label")} className="ml-4 flex gap-1">
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end ?? false}
                className={({ isActive }) =>
                  `flex min-h-11 items-center gap-2 rounded-control px-3 text-sm font-semibold transition-colors ${
                    isActive
                      ? "bg-accent-soft text-accent"
                      : "text-ink-muted hover:bg-surface-muted hover:text-ink"
                  }`
                }
              >
                <item.icon aria-hidden="true" size={18} />
                {t(item.key)}
              </NavLink>
            ))}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-2">
          <LanguageToggle />
          <NotificationBell />
          <ThemeToggle />
          <UserMenu />
        </div>
      </header>

      <main
        id="main"
        tabIndex={-1}
        className="relative min-h-0 flex-1 overflow-y-auto outline-none"
      >
        <Outlet />
      </main>

      {!isDesktop && items.length > 1 && (
        <nav
          aria-label={t("nav.label")}
          className="z-30 flex shrink-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
        >
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end ?? false}
              className={({ isActive }) =>
                `flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold ${
                  isActive ? "text-accent" : "text-ink-muted"
                }`
              }
            >
              <item.icon aria-hidden="true" size={20} />
              {t(item.key)}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
