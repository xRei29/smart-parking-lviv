import { useTranslation } from "react-i18next";
import { Outlet, useLocation } from "react-router";
import { navItems } from "./nav";
import { useMe } from "../account/useAuth";

/** The centered column of a driver's page, with the title of the section taken from the menu. */
export function PageLayout({ wide = false }: { wide?: boolean }) {
  const { t } = useTranslation();
  const me = useMe();
  const path = useLocation().pathname;
  const item = navItems(me.data?.role).find((entry) => entry.to === path);

  return (
    <div className={`mx-auto space-y-4 p-4 sm:p-6 ${wide ? "max-w-6xl" : "max-w-2xl"}`}>
      {item && <h1 className="text-3xl font-extrabold tracking-tight">{t(item.key)}</h1>}
      <Outlet />
    </div>
  );
}
