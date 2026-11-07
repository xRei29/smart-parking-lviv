import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import type { AuthUser } from "./accountApi";
import { useLogout, useMe } from "./useAuth";

interface NavItem {
  to: string;
  key: string;
  end?: boolean;
}

const DRIVER: NavItem[] = [
  { to: "/", key: "nav.planner", end: true },
  { to: "/session", key: "nav.session" },
  { to: "/vehicles", key: "nav.vehicles" },
  { to: "/payments", key: "nav.payments" },
  { to: "/fines", key: "nav.fines" },
];

const BY_ROLE: Record<AuthUser["role"], NavItem[]> = {
  driver: DRIVER,
  inspector: [
    { to: "/", key: "nav.map", end: true },
    { to: "/inspector", key: "nav.inspector" },
  ],
  admin: [
    { to: "/", key: "nav.map", end: true },
    { to: "/admin", key: "nav.admin" },
  ],
};

/** Section tabs of the side panel: they depend on the role. Visitors see the driver's tabs. */
export function PanelNav() {
  const { t } = useTranslation();
  const me = useMe();
  const logout = useLogout();

  const items = me.data ? BY_ROLE[me.data.role] : [...DRIVER, { to: "/login", key: "nav.login" }];

  return (
    <div className="mb-3">
      <nav aria-label={t("nav.label")} className="flex gap-1 overflow-x-auto">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            className={({ isActive }) =>
              `flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-card border px-2 text-sm font-medium ${
                isActive ? "border-accent bg-accent text-surface" : "border-line"
              }`
            }
          >
            {t(item.key)}
          </NavLink>
        ))}
      </nav>
      {me.data && (
        <p className="mt-2 flex items-center justify-between gap-2 text-xs text-ink-muted">
          <span>
            {t("account.signedInAs", { name: me.data.name })} ({t(`account.role.${me.data.role}`)})
          </span>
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
