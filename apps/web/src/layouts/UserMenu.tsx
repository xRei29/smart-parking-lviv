import { LifeBuoy, LogOut, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { useLogout, useMe } from "../account/useAuth";
import { applyFontScale, FONT_SCALES, readFontScale, type FontScale } from "../theme/fontSize";
import { buttonClass } from "../ui/Button";

/** The avatar with a small menu (name, role, sign out); a visitor gets a sign-in button. */
export function UserMenu() {
  const { t } = useTranslation();
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [scale, setScale] = useState<FontScale>(readFontScale);
  const root = useRef<HTMLDivElement>(null);

  // Close on a click outside and on Escape.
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

  if (!me.data) {
    if (me.isPending) return <div className="h-11 w-11" aria-hidden="true" />;
    return (
      <Link to="/login" className={buttonClass("primary", "min-h-11")}>
        {t("nav.login")}
      </Link>
    );
  }

  const user = me.data;
  const initial = user.name.trim().charAt(0).toUpperCase() || "?";

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("account.menu")}
        onClick={() => setOpen((value) => !value)}
        className="flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-base font-bold text-accent"
      >
        {initial}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-12 z-50 w-64 rounded-card border border-line bg-surface p-2 shadow-panel"
        >
          <div className="px-3 py-2">
            <p className="truncate font-semibold">{user.name}</p>
            <p className="text-sm text-ink-muted">{t(`account.role.${user.role}`)}</p>
          </div>
          <div className="px-3 pb-2" role="group" aria-label={t("a11y.textSize")}>
            <p className="eyebrow mb-1.5">{t("a11y.textSize")}</p>
            <div className="grid grid-cols-3 gap-1 rounded-control bg-surface-sunken p-1">
              {FONT_SCALES.map((item, index) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={scale === item}
                  aria-label={t(`a11y.size.${item}`)}
                  onClick={() => {
                    setScale(item);
                    applyFontScale(item);
                  }}
                  className={`rounded-lg font-bold ${
                    scale === item ? "bg-accent text-accent-ink" : "text-ink-muted hover:text-ink"
                  }`}
                  style={{ fontSize: `${0.875 + index * 0.1875}rem` }}
                >
                  A
                </button>
              ))}
            </div>
          </div>
          {user.role !== "driver" && (
            <Link
              to="/security"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2 rounded-control px-3 font-medium hover:bg-surface-muted"
            >
              <ShieldCheck aria-hidden="true" size={18} />
              {t("security.menu")}
            </Link>
          )}
          <Link
            to="/support"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2 rounded-control px-3 font-medium hover:bg-surface-muted"
          >
            <LifeBuoy aria-hidden="true" size={18} />
            {t("nav.support")}
          </Link>
          <button
            type="button"
            role="menuitem"
            disabled={logout.isPending}
            onClick={() => {
              // leave first: the guarded page would otherwise send the visitor to /login
              setOpen(false);
              navigate("/", { replace: true });
              logout.mutate();
            }}
            className="flex w-full items-center gap-2 rounded-control px-3 text-left font-medium hover:bg-surface-muted"
          >
            <LogOut aria-hidden="true" size={18} />
            {t("account.logout")}
          </button>
        </div>
      )}
    </div>
  );
}
