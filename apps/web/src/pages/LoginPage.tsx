import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useSearchParams } from "react-router";
import { LoginPanel } from "../account/LoginPanel";
import { errorKey } from "../account/errors";
import { useEmailLogin, useMe } from "../account/useAuth";
import { HOME } from "../layouts/nav";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";

/** Only a path inside the site may be used after signing in (no open redirect). */
export function safeNext(next: string | null): string | null {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : null;
}

/** `/login`: e-mail and password, and the demo accounts. A signed-in user is sent onwards. */
export function LoginPage() {
  const { t } = useTranslation();
  const me = useMe();
  const [params] = useSearchParams();
  const login = useEmailLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const next = safeNext(params.get("next"));
  if (me.data) return <Navigate to={next ?? HOME[me.data.role]} replace />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate({ email, password });
  };

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">{t("auth.loginTitle")}</h1>
      <p className="mb-6 mt-2 text-ink-muted">{next ? t("auth.needLogin") : t("auth.loginText")}</p>

      <form onSubmit={submit} className="space-y-4">
        <Field
          label={t("auth.email")}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Field
          label={t("auth.password")}
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {login.isError && <Alert>{t(errorKey(login.error))}</Alert>}
        <Button type="submit" className="w-full" disabled={login.isPending}>
          {login.isPending ? t("auth.working") : t("auth.submitLogin")}
        </Button>
      </form>

      <p className="mt-4 text-sm text-ink-muted">
        {t("auth.noAccount")}{" "}
        <Link
          to="/register"
          className="inline-flex min-h-11 items-center font-semibold text-accent underline"
        >
          {t("nav.register")}
        </Link>
      </p>

      <div className="my-6 flex items-center gap-3 text-xs uppercase tracking-wide text-ink-muted">
        <span className="h-px flex-1 bg-line" />
        {t("auth.demoTitle")}
        <span className="h-px flex-1 bg-line" />
      </div>
      <LoginPanel />
    </>
  );
}
