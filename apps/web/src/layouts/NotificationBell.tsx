import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { formatDateTime } from "../account/format";
import {
  fetchNotifications,
  markNotificationsRead,
  type AppNotification,
} from "../account/accountApi";
import { useMe } from "../account/useAuth";
import { formatUah } from "../plan/format";

/** Text of a notification by its kind; `data` fills the placeholders. */
function textOf(n: AppNotification, t: TFunction): string {
  const data = n.data as Record<string, string | number | null>;
  switch (n.kind) {
    case "expiring":
      return t("bell.expiring", { site: data["siteName"], left: data["leftMin"] });
    case "expired":
      return t("bell.expired", { site: data["siteName"] });
    case "stay_limit":
      return t("bell.stayLimit", {
        site: data["siteName"],
        left: Math.max(0, Number(data["maxStayMin"]) - Number(data["elapsedMin"])),
      });
    case "long_stay":
      return t("bell.longStay", {
        site: data["siteName"],
        hours: Math.floor(Number(data["elapsedMin"]) / 60),
      });
    case "autopay_paid":
      return t("bell.autopay", {
        amount: formatUah(Number(data["amountUah"])),
        card: data["cardLast4"] ?? "",
      });
  }
}

/** The bell of a driver: reminders and events, with a counter of the unread ones. */
export function NotificationBell() {
  const { t } = useTranslation();
  const me = useMe();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const isDriver = me.data?.role === "driver";

  const list = useQuery({
    queryKey: ["notifications"],
    queryFn: fetchNotifications,
    enabled: isDriver,
    refetchInterval: 30_000,
  });
  const read = useMutation({
    mutationFn: markNotificationsRead,
    onSuccess: (data) => queryClient.setQueryData(["notifications"], data),
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!isDriver) return null;
  const unread = list.data?.unread ?? 0;
  const items = list.data?.notifications ?? [];

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread > 0 ? t("bell.labelUnread", { n: unread }) : t("bell.label")}
        onClick={() => {
          const next = !open;
          setOpen(next);
          // opening the bell shows the new ones; they count as read when it is closed again
          if (!next && unread > 0) read.mutate();
        }}
        className="relative flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface-muted text-ink"
      >
        <Bell aria-hidden="true" size={18} />
        {unread > 0 && (
          <span className="absolute right-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-accent-ink">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={t("bell.label")}
          className="absolute right-0 top-12 z-50 w-[min(22rem,calc(100vw-1.5rem))] rounded-card border border-line bg-surface p-2 shadow-panel"
        >
          <p className="eyebrow px-3 py-2">{t("bell.title")}</p>
          {items.length === 0 ? (
            <p className="px-3 pb-3 text-sm text-ink-muted">{t("bell.empty")}</p>
          ) : (
            <ul className="max-h-80 overflow-y-auto">
              {items.map((item) => (
                <li
                  key={item.id}
                  className={`rounded-control px-3 py-2 ${item.read ? "" : "bg-accent-soft"}`}
                >
                  <p className="text-sm font-semibold">{textOf(item, t)}</p>
                  <p className="text-xs text-ink-muted">{formatDateTime(item.createdAt)}</p>
                  {(item.kind === "expiring" || item.kind === "expired") && (
                    <Link
                      to="/app/session"
                      onClick={() => setOpen(false)}
                      className="inline-flex min-h-11 items-center text-sm font-semibold text-accent underline"
                    >
                      {t("bell.extend")}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
