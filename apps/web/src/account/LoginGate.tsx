import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { errorKey } from "./errors";
import { useLogin, useMe } from "./useAuth";

/** Shows its content to a signed-in user, and a demo sign-in prompt to everyone else. */
export function LoginGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const me = useMe();
  const login = useLogin();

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
  if (me.data) return <>{children}</>;

  return (
    <section aria-labelledby="login-title" className="rounded-card border border-line p-3">
      <h2 id="login-title" className="text-base font-bold">
        {t("account.loginTitle")}
      </h2>
      <p className="my-2 text-sm text-ink-muted">{t("account.loginText")}</p>
      {login.isError && (
        <p role="alert" className="mb-2 text-sm text-warning-text">
          {t(errorKey(login.error))}
        </p>
      )}
      <button
        type="button"
        disabled={login.isPending}
        onClick={() => login.mutate()}
        className="w-full rounded-card bg-accent px-4 font-semibold text-surface disabled:opacity-50"
      >
        {login.isPending ? t("account.loggingIn") : t("account.login")}
      </button>
    </section>
  );
}
