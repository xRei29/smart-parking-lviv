import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { errorKey } from "../account/errors";
import {
  disableTwoFactor,
  enableTwoFactor,
  fetchTwoFactor,
  startTwoFactor,
  type TwoFactorSetup,
} from "../account/accountApi";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Field } from "../ui/Field";

/** The QR code as an image made on the device (the secret is not sent to any service). */
function Qr({ url }: { url: string }) {
  const { t } = useTranslation();
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void QRCode.toDataURL(url, { margin: 1, width: 192 }).then((data) => alive && setSrc(data));
    return () => {
      alive = false;
    };
  }, [url]);
  return src ? (
    <img
      src={src}
      width={192}
      height={192}
      alt={t("security.qrAlt")}
      className="rounded-control bg-white p-1"
    />
  ) : (
    <div className="h-48 w-48 animate-pulse rounded-control bg-surface-sunken" aria-hidden="true" />
  );
}

/** `/security`: two-factor sign-in for the inspector and the administrator. */
export function SecurityPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ["two-factor"], queryFn: fetchTwoFactor });
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["two-factor"] });

  const start = useMutation({ mutationFn: startTwoFactor, onSuccess: setSetup });
  const enable = useMutation({
    mutationFn: () => enableTwoFactor(code),
    onSuccess: async (result) => {
      setRecovery(result.recoveryCodes);
      setSetup(null);
      setCode("");
      await refresh();
    },
  });
  const disable = useMutation({
    mutationFn: () => disableTwoFactor(code),
    onSuccess: async () => {
      setCode("");
      setRecovery(null);
      await refresh();
    },
  });

  const enabled = status.data?.enabled ?? false;
  const submitEnable = (event: FormEvent) => {
    event.preventDefault();
    enable.mutate();
  };
  const submitDisable = (event: FormEvent) => {
    event.preventDefault();
    disable.mutate();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 sm:p-6">
      <h1 className="text-3xl font-extrabold tracking-tight">{t("security.title")}</h1>

      <Card>
        <p className="eyebrow">{t("security.twoFactor")}</p>
        <p className="mt-1 text-lg font-bold">
          {status.isPending ? t("account.loading") : enabled ? t("security.on") : t("security.off")}
        </p>
        <p className="mt-1 text-sm text-ink-muted">{t("security.text")}</p>

        {recovery && (
          <div
            role="status"
            className="mt-4 rounded-control border border-accent bg-accent-soft p-4"
          >
            <p className="font-semibold">{t("security.recoveryTitle")}</p>
            <p className="mb-2 text-sm text-ink-muted">{t("security.recoveryText")}</p>
            <ul className="grid grid-cols-2 gap-1 font-mono text-sm tabular">
              {recovery.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {!enabled && !setup && (
          <Button
            className="mt-4"
            onClick={() => start.mutate()}
            disabled={start.isPending || status.isPending}
          >
            {t("security.start")}
          </Button>
        )}
        {start.isError && <Alert className="mt-3">{t(errorKey(start.error))}</Alert>}

        {setup && (
          <form onSubmit={submitEnable} className="mt-4 space-y-4">
            <p className="text-sm">{t("security.scan")}</p>
            <div className="flex flex-wrap items-center gap-4">
              <Qr url={setup.otpauthUrl} />
              <div className="min-w-0">
                <p className="eyebrow">{t("security.key")}</p>
                <p className="break-all font-mono text-sm tabular">{setup.secret}</p>
              </div>
            </div>
            <Field
              label={t("security.firstCode")}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
            />
            {enable.isError && <Alert>{t(errorKey(enable.error))}</Alert>}
            <Button type="submit" disabled={enable.isPending || code.length !== 6}>
              {t("security.enable")}
            </Button>
          </form>
        )}

        {enabled && (
          <form onSubmit={submitDisable} className="mt-4 space-y-3">
            <Field
              label={t("security.disableCode")}
              autoComplete="one-time-code"
              maxLength={20}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            {disable.isError && <Alert>{t(errorKey(disable.error))}</Alert>}
            <Button
              type="submit"
              variant="danger"
              disabled={disable.isPending || code.trim().length < 6}
            >
              {t("security.disable")}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
