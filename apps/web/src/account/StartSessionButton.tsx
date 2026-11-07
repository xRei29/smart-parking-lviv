import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { loginAsDriver, startSession } from "./accountApi";
import { errorKey } from "./errors";
import { useMe } from "./useAuth";

/**
 * "Start parking here" for a paid site. A visitor who is not signed in is signed in as the
 * demo driver first (no password), then the session starts and the Session tab opens.
 */
export function StartSessionButton({ siteId }: { siteId: number }) {
  const { t } = useTranslation();
  const me = useMe();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const start = useMutation({
    mutationFn: async () => {
      if (!me.data) await loginAsDriver();
      return startSession(siteId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      void navigate("/session");
    },
  });

  const label = start.isPending
    ? t("session.starting")
    : me.data
      ? t("session.start")
      : t("session.loginAndStart");

  return (
    <div className="mt-2">
      <button
        type="button"
        disabled={start.isPending}
        onClick={() => start.mutate()}
        className="w-full rounded-card bg-accent px-4 font-semibold text-surface disabled:opacity-50"
      >
        {label}
      </button>
      {start.isError && (
        <p role="alert" className="mt-1 text-sm text-warning-text">
          {t(errorKey(start.error))}
        </p>
      )}
    </div>
  );
}
