import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { AuthUser } from "./accountApi";
import { LoginPanel } from "./LoginPanel";
import { useLogout, useMe } from "./useAuth";

/**
 * Shows its content only to a signed-in user of the given role. Everyone else gets what they
 * need: a sign-in form, or a note (with a way to switch accounts) when the role is wrong.
 * The server checks the role again on every request; this only keeps the screens tidy.
 */
export function RoleGate({ role, children }: { role: AuthUser["role"]; children: ReactNode }) {
  const { t } = useTranslation();
  const me = useMe();
  const logout = useLogout();

  if (me.isPending) return <p className="text-sm text-ink-muted">{t("account.loading")}</p>;
  if (me.isError) {
    return (
      <div role="alert" className="rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
        <p>{t("account.loadError")}</p>
        <button
          type="button"
          onClick={() => void me.refetch()}
          className="mt-2 rounded-card border border-line px-4 font-medium"
        >
          {t("account.retry")}
        </button>
      </div>
    );
  }
  if (!me.data) return <LoginPanel initialRole={role} />;
  if (me.data.role === role) return <>{children}</>;

  return (
    <div role="alert" className="rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
      <p>
        {t("account.wrongRole", {
          role: t(`account.role.${role}`),
          current: t(`account.role.${me.data.role}`),
        })}
      </p>
      <button
        type="button"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
        className="mt-2 rounded-card border border-line px-4 font-medium"
      >
        {t("account.switchAccount")}
      </button>
    </div>
  );
}
