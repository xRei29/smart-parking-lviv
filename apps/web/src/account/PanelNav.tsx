import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import { useLogout, useMe } from "./useAuth";

const LINKS = [
  { to: "/", key: "nav.planner", end: true },
  { to: "/session", key: "nav.session", end: false },
  { to: "/vehicles", key: "nav.vehicles", end: false },
  { to: "/payments", key: "nav.payments", end: false },
] as const;

/** Section tabs of the side panel and the "signed in as" line. */
export function PanelNav() {
  const { t } = useTranslation();
  const me = useMe();
  const logout = useLogout();

  return (
    <div className="mb-3">
      <nav aria-label={t("nav.label")} className="flex gap-1 overflow-x-auto">
        {LINKS.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.end}
            className={({ isActive }) =>
              `flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-card border px-2 text-sm font-medium ${
                isActive ? "border-accent bg-accent text-surface" : "border-line"
              }`
            }
          >
            {t(link.key)}
          </NavLink>
        ))}
      </nav>
      {me.data && (
        <p className="mt-2 flex items-center justify-between gap-2 text-xs text-ink-muted">
          <span>{t("account.signedInAs", { name: me.data.name })}</span>
          <button
            type="button"
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
            className="rounded-card border border-line px-3 text-xs"
          >
            {t("account.logout")}
          </button>
        </p>
      )}
    </div>
  );
}
