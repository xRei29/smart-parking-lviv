import {
  Car,
  CreditCard,
  LayoutDashboard,
  Map as MapIcon,
  ScanSearch,
  Settings2,
  TimerReset,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { AuthUser } from "../account/accountApi";

export interface NavItem {
  to: string;
  /** i18n key of the label. */
  key: string;
  icon: LucideIcon;
  end?: boolean;
}

const MAP: NavItem = { to: "/map", key: "nav.map", icon: MapIcon };

/** Where each role lands right after signing in. */
export const HOME: Record<AuthUser["role"], string> = {
  driver: "/app",
  inspector: "/inspector",
  admin: "/admin",
};

const BY_ROLE: Record<AuthUser["role"], NavItem[]> = {
  driver: [
    { to: "/app", key: "nav.overview", icon: LayoutDashboard, end: true },
    MAP,
    { to: "/app/session", key: "nav.session", icon: TimerReset },
    { to: "/app/vehicles", key: "nav.vehicles", icon: Car },
    { to: "/app/payments", key: "nav.payments", icon: CreditCard },
    { to: "/app/fines", key: "nav.fines", icon: TriangleAlert },
  ],
  inspector: [{ to: "/inspector", key: "nav.inspector", icon: ScanSearch }, MAP],
  admin: [{ to: "/admin", key: "nav.admin", icon: Settings2 }, MAP],
};

/** The menu of a role; a visitor only has the map. */
export function navItems(role: AuthUser["role"] | undefined): NavItem[] {
  return role ? BY_ROLE[role] : [MAP];
}
