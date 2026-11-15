import { Link } from "react-router";
import { useTranslation } from "react-i18next";

/** The "P" tile and the name of the service; leads to the start page. */
export function Logo({ to = "/", compact = false }: { to?: string; compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <Link to={to} className="flex items-center gap-2.5 font-bold tracking-tight">
      <span
        aria-hidden="true"
        className="flex h-9 w-9 items-center justify-center rounded-control bg-accent text-lg font-extrabold text-accent-ink"
      >
        P
      </span>
      <span className={compact ? "hidden sm:inline" : ""}>{t("appTitle")}</span>
    </Link>
  );
}
