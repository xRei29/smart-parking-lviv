import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { INPUT_CLASS } from "../ui/Field";
import { errorKey } from "./errors";
import { useVerifyTwoFactor } from "./useAuth";

/** The second step of the staff sign-in: the code from the authenticator app, or a recovery code. */
export function TwoFactorStep({
  challengeToken,
  onCancel,
}: {
  challengeToken: string;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const verify = useVerifyTwoFactor();
  const [code, setCode] = useState("");
  const id = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    verify.mutate({ challengeToken, code });
  };

  return (
    <form onSubmit={submit} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="text-base font-bold">
        {t("twoFactor.title")}
      </h3>
      <p className="mb-3 mt-1 text-sm text-ink-muted">{t("twoFactor.text")}</p>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {t("twoFactor.code")}
      </label>
      <input
        id={id}
        inputMode="text"
        autoComplete="one-time-code"
        autoFocus
        maxLength={20}
        value={code}
        onChange={(event) => setCode(event.target.value)}
        className={`${INPUT_CLASS} tabular tracking-widest`}
      />
      <p className="mt-1 text-xs text-ink-muted">{t("twoFactor.recoveryHint")}</p>
      {verify.isError && <Alert className="mt-3">{t(errorKey(verify.error))}</Alert>}
      <Button
        type="submit"
        className="mt-4 w-full"
        disabled={verify.isPending || code.trim().length < 6}
      >
        {verify.isPending ? t("account.loggingIn") : t("twoFactor.confirm")}
      </Button>
      <Button variant="ghost" className="mt-1 w-full" onClick={onCancel}>
        {t("pay.cancel")}
      </Button>
    </form>
  );
}
