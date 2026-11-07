import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { AuthUser } from "./accountApi";
import { errorKey } from "./errors";
import { useLogin } from "./useAuth";

const ROLES: AuthUser["role"][] = ["driver", "inspector", "admin"];

/**
 * Demo sign-in. The driver needs no password; the inspector and the administrator do (the
 * passwords are set in .env). `initialRole` lets a screen offer the role it needs.
 */
export function LoginPanel({ initialRole = "driver" }: { initialRole?: AuthUser["role"] }) {
  const { t } = useTranslation();
  const login = useLogin();
  const passwordId = useId();
  const [role, setRole] = useState<AuthUser["role"]>(initialRole);
  const [password, setPassword] = useState("");

  const needsPassword = role !== "driver";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate({ role, ...(needsPassword ? { password } : {}) });
  };

  return (
    <section aria-labelledby="login-title" className="rounded-card border border-line p-3">
      <h2 id="login-title" className="text-base font-bold">
        {t("account.loginTitle")}
      </h2>
      <p className="my-2 text-sm text-ink-muted">{t("account.loginText")}</p>

      <form onSubmit={submit}>
        <div role="radiogroup" aria-label={t("account.chooseRole")} className="mb-2 flex gap-1">
          {ROLES.map((item) => (
            <button
              key={item}
              type="button"
              role="radio"
              aria-checked={role === item}
              onClick={() => setRole(item)}
              className={`flex-1 rounded-card border px-2 text-sm font-medium ${
                role === item ? "border-accent bg-accent text-surface" : "border-line"
              }`}
            >
              {t(`account.role.${item}`)}
              <span className="block text-xs font-normal opacity-80">
                {t(`account.roleHint.${item}`)}
              </span>
            </button>
          ))}
        </div>

        {needsPassword && (
          <div className="mb-2">
            <label htmlFor={passwordId} className="mb-1 block text-sm font-semibold">
              {t("account.password")}
            </label>
            <input
              id={passwordId}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="min-h-11 w-full rounded-card border border-line bg-surface px-3 text-base text-ink"
            />
            <p className="mt-1 text-xs text-ink-muted">{t("account.staffNote")}</p>
          </div>
        )}

        {login.isError && (
          <p role="alert" className="mb-2 text-sm text-warning-text">
            {t(errorKey(login.error))}
          </p>
        )}
        <button
          type="submit"
          disabled={login.isPending || (needsPassword && password === "")}
          className="w-full rounded-card bg-accent px-4 font-semibold text-surface disabled:opacity-50"
        >
          {login.isPending
            ? t("account.loggingIn")
            : role === "driver"
              ? t("account.login")
              : t("account.loginStaff")}
        </button>
      </form>
    </section>
  );
}
