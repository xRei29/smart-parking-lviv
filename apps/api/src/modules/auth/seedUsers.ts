import { hash } from "@node-rs/argon2";
import type { DataProtector } from "../../security/crypto.js";
import type { AuthRepo, Role } from "./repo.js";

export interface DemoPasswords {
  inspector?: string | undefined;
  admin?: string | undefined;
}

const NAMES: Record<Role, string> = {
  driver: "Демо-водій",
  inspector: "Демо-інспектор",
  admin: "Демо-адміністратор",
};

/**
 * Creates the demo accounts. The driver needs no password (anyone can try the service);
 * inspector and admin are created only when their password is set in .env, so a missing
 * password never leaves a privileged account open.
 */
export async function seedDemoUsers(
  repo: AuthRepo,
  protector: DataProtector,
  passwords: DemoPasswords,
): Promise<Role[]> {
  const created: Role[] = [];
  const accounts: [Role, string | null | undefined][] = [
    ["driver", null],
    ["inspector", passwords.inspector],
    ["admin", passwords.admin],
  ];
  for (const [role, password] of accounts) {
    if (password === undefined) continue;
    await repo.upsertUser({
      login: role,
      role,
      nameEnc: protector.encrypt(NAMES[role]),
      passwordHash: password === null ? null : await hash(password),
    });
    created.push(role);
  }
  return created;
}
