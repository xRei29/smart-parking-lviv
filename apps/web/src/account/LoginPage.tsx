import { Navigate } from "react-router";
import type { AuthUser } from "./accountApi";
import { LoginPanel } from "./LoginPanel";
import { useMe } from "./useAuth";

/** Where each role lands right after signing in. */
const HOME: Record<AuthUser["role"], string> = {
  driver: "/session",
  inspector: "/inspector",
  admin: "/admin",
};

/** `/login`: the sign-in form; a signed-in user is sent to the screen of their role. */
export function LoginPage() {
  const me = useMe();
  if (me.data) return <Navigate to={HOME[me.data.role]} replace />;
  return <LoginPanel />;
}
