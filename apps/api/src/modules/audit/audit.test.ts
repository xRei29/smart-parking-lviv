import { describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AdminService } from "../admin/service.js";
import type { AuthService, AuthUser } from "../auth/service.js";
import {
  AUDIT_LIST_MAX,
  createAuditService,
  type AuditEntry,
  type AuditRecord,
  type AuditRepo,
} from "./audit.js";

function memoryRepo() {
  const entries: AuditRecord[] = [];
  const limits: number[] = [];
  const repo: AuditRepo = {
    add: async (entry: AuditEntry) => {
      entries.unshift({
        id: entries.length + 1,
        actorId: entry.actorId,
        actorRole: entry.actorRole,
        action: entry.action,
        target: entry.target ?? null,
        detail: entry.detail ?? {},
        createdAt: "2026-11-15T10:00:00.000Z",
      });
    },
    list: async (limit) => {
      limits.push(limit);
      return entries.slice(0, limit);
    },
  };
  return { repo, entries, limits };
}

describe("audit service", () => {
  it("records entries and lists them, newest first", async () => {
    const { repo } = memoryRepo();
    const audit = createAuditService(repo);
    await audit.record({ actorId: 3, actorRole: "admin", action: "tariff.update", target: "1" });
    await audit.record({ actorId: 2, actorRole: "inspector", action: "fine.issue", target: "9" });
    const list = await audit.list();
    expect(list.map((e) => e.action)).toEqual(["fine.issue", "tariff.update"]);
  });

  it("never breaks the action it describes: a failing log is swallowed", async () => {
    const audit = createAuditService({
      add: async () => {
        throw new Error("database is down");
      },
      list: async () => [],
    });
    await expect(
      audit.record({ actorId: 1, actorRole: "admin", action: "tariff.update" }),
    ).resolves.toBeUndefined();
  });

  it("keeps the list size within sensible limits", async () => {
    const { repo, limits } = memoryRepo();
    const audit = createAuditService(repo);
    await audit.list(100000);
    await audit.list(0);
    await audit.list();
    expect(limits).toEqual([AUDIT_LIST_MAX, 1, 100]);
  });
});

describe("the log over HTTP", () => {
  const users: Record<string, AuthUser> = {
    inspector: { id: 2, role: "inspector", name: "Інспектор" },
    admin: { id: 3, role: "admin", name: "Адмін" },
  };
  const auth = {
    authenticate: async (token: string) => users[token] ?? null,
  } as unknown as AuthService;

  it("is shown to the administrator only", async () => {
    const { repo } = memoryRepo();
    const audit = createAuditService(repo);
    await audit.record({ actorId: 2, actorRole: "inspector", action: "fine.issue", target: "9" });
    const app = await buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth,
      admin: {} as AdminService,
      audit,
    });
    const get = (token?: string) =>
      app.inject({
        method: "GET",
        url: "/admin/audit",
        ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
      });
    expect((await get()).statusCode).toBe(401);
    expect((await get("inspector")).statusCode).toBe(403);
    const ok = await get("admin");
    expect(ok.statusCode).toBe(200);
    expect(ok.json().entries).toEqual([expect.objectContaining({ action: "fine.issue" })]);
  });
});
