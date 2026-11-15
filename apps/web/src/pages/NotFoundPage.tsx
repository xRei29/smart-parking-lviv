import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { buttonClass } from "../ui/Button";

/** Any address that does not exist. */
export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas p-6 text-center">
      <p className="text-7xl font-extrabold tracking-tight text-accent">404</p>
      <h1 className="text-2xl font-bold">{t("notFound.title")}</h1>
      <p className="max-w-md text-ink-muted">{t("notFound.text")}</p>
      <Link to="/" className={buttonClass("primary", "mt-2")}>
        {t("notFound.home")}
      </Link>
    </main>
  );
}
