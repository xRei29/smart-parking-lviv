import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate } from "react-router";
import { errorKey } from "../account/errors";
import { useMe, useRegister } from "../account/useAuth";
import { HOME } from "../layouts/nav";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";

/** `/register`: a new driver account. */
export function RegisterPage() {
  const { t } = useTranslation();
  const me = useMe();
  const register = useRegister();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  if (me.data) return <Navigate to={HOME[me.data.role]} replace />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    register.mutate({ name, email, password });
  };

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">{t("auth.registerTitle")}</h1>
      <p className="mb-6 mt-2 text-ink-muted">{t("auth.registerText")}</p>

      <form onSubmit={submit} className="space-y-4">
        <Field
          label={t("auth.name")}
          autoComplete="name"
          required
          minLength={2}
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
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
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={100}
          hint={t("auth.passwordHint")}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {register.isError && <Alert>{t(errorKey(register.error))}</Alert>}
        <Button type="submit" className="w-full" disabled={register.isPending}>
          {register.isPending ? t("auth.working") : t("auth.submitRegister")}
        </Button>
      </form>

      <p className="mt-4 text-sm text-ink-muted">
        {t("auth.haveAccount")}{" "}
        <Link
          to="/login"
          className="inline-flex min-h-11 items-center font-semibold text-accent underline"
        >
          {t("nav.login")}
        </Link>
      </p>
    </>
  );
}
