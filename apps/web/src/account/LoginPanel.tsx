import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { INPUT_CLASS } from "../ui/Field";
import type { AuthUser } from "./accountApi";
import { errorKey } from "./errors";
import { TwoFactorStep } from "./TwoFactorStep";
import { useLogin } from "./useAuth";

const ROLES: AuthUser["role"][] = ["driver", "inspector", "admin"];

/**
 * Demo sign-in. The driver needs no password; the inspector and the administrator do (the
 * passwords are set in .env).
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

  // the password was right and the account asks for a code from the authenticator app
  const challenge = login.data?.requires2fa ? login.data.challengeToken : null;
  if (challenge) {
    return (
      <section className="rounded-card border border-line bg-surface-muted p-4">
        <TwoFactorStep
          challengeToken={challenge}
          onCancel={() => {
            login.reset();
            setPassword("");
          }}
        />
      </section>
    );
  }

  return (
    <section
      aria-labelledby="login-title"
      className="rounded-card border border-line bg-surface-muted p-4"
    >
      <h2 id="login-title" className="text-base font-bold">
        {t("account.loginTitle")}
      </h2>
      <p className="mb-3 mt-1 text-sm text-ink-muted">{t("auth.demoText")}</p>

      <form onSubmit={submit}>
        <div role="radiogroup" aria-label={t("account.chooseRole")} className="mb-3 flex gap-2">
          {ROLES.map((item) => (
            <button
              key={item}
              type="button"
              role="radio"
              aria-checked={role === item}
              onClick={() => setRole(item)}
              className={`flex-1 rounded-control border px-2 py-1 text-sm font-semibold transition-colors ${
                role === item
                  ? "border-accent bg-accent text-accent-ink"
                  : "border-line-strong bg-surface hover:bg-surface-muted"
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
          <div className="mb-3">
            <label htmlFor={passwordId} className="mb-1 block text-sm font-semibold">
              {t("account.password")}
            </label>
            <input
              id={passwordId}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={INPUT_CLASS}
            />
            <p className="mt-1 text-xs text-ink-muted">{t("account.staffNote")}</p>
          </div>
        )}

        {login.isError && <Alert className="mb-3">{t(errorKey(login.error))}</Alert>}
        <Button
          type="submit"
          variant="secondary"
          className="w-full"
          disabled={login.isPending || (needsPassword && password === "")}
        >
          {login.isPending
            ? t("account.loggingIn")
            : role === "driver"
              ? t("account.login")
              : t("account.loginStaff")}
        </Button>
      </form>
    </section>
  );
}
