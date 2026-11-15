import { useTranslation } from "react-i18next";
import { Navigate, Outlet, useLocation } from "react-router";
import { HOME } from "../layouts/nav";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import type { AuthUser } from "./accountApi";
import { useMe } from "./useAuth";

/**
 * A route guard: the pages inside are for one role. A visitor is sent to the sign-in page (and
 * brought back afterwards), someone with another role to the home page of their own role.
 * The server checks the role again on every request; this only keeps the screens tidy.
 */
export function RequireRole({ role }: { role: AuthUser["role"] | AuthUser["role"][] }) {
  const { t } = useTranslation();
  const me = useMe();
  const location = useLocation();

  if (me.isPending) {
    return (
      <p role="status" className="p-6 text-sm text-ink-muted">
        {t("account.loading")}
      </p>
    );
  }
  if (me.isError) {
    return (
      <div className="mx-auto max-w-lg p-6">
        <Alert>
          <p>{t("account.loadError")}</p>
          <Button variant="secondary" className="mt-2" onClick={() => void me.refetch()}>
            {t("account.retry")}
          </Button>
        </Alert>
      </div>
    );
  }
  if (!me.data) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  const allowed = Array.isArray(role) ? role : [role];
  if (!allowed.includes(me.data.role)) return <Navigate to={HOME[me.data.role]} replace />;
  return <Outlet />;
}
