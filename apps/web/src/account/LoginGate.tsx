import type { ReactNode } from "react";
import { RoleGate } from "./RoleGate";

/** The driver's screens: sign in as the demo driver (or switch from another role). */
export function LoginGate({ children }: { children: ReactNode }) {
  return <RoleGate role="driver">{children}</RoleGate>;
}
