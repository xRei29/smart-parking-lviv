import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

/** What is written to the log: who did what, to which object, and a few details. */
export interface AuditEntry {
  actorId: number | null;
  actorRole: string | null;
  /** A short code such as "tariff.update", "fine.issue", "login.staff". */
  action: string;
  target?: string | null;
  detail?: Record<string, unknown>;
}

export interface AuditRecord {
  id: number;
  actorId: number | null;
  actorRole: string | null;
  action: string;
  target: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface AuditRepo {
  add(entry: AuditEntry): Promise<void>;
  list(limit: number): Promise<AuditRecord[]>;
}

export interface AuditService {
  /** Writes an entry. The log must never break the action it describes, so errors are swallowed. */
  record(entry: AuditEntry): Promise<void>;
  list(limit?: number): Promise<AuditRecord[]>;
}

export const AUDIT_LIST_MAX = 200;

export function createAuditService(repo: AuditRepo): AuditService {
  return {
    async record(entry) {
      try {
        await repo.add(entry);
      } catch {
        // the action itself already succeeded
      }
    },
    list: (limit = 100) => repo.list(Math.min(Math.max(1, limit), AUDIT_LIST_MAX)),
  };
}

export function createAuditRepo(db: Kysely<Database>): AuditRepo {
  return {
    async add(entry) {
      await sql`
        INSERT INTO audit_log (actor_id, actor_role, action, target, detail)
        VALUES (${entry.actorId}, ${entry.actorRole}, ${entry.action}, ${entry.target ?? null},
                ${JSON.stringify(entry.detail ?? {})}::jsonb)`.execute(db);
    },

    async list(limit) {
      const result = await sql<{
        id: string;
        actor_id: string | null;
        actor_role: string | null;
        action: string;
        target: string | null;
        detail: Record<string, unknown>;
        created_at: Date;
      }>`
        SELECT id::text AS id, actor_id::text AS actor_id, actor_role, action, target, detail,
               created_at
        FROM audit_log ORDER BY created_at DESC, id DESC LIMIT ${limit}`.execute(db);
      return result.rows.map((r) => ({
        id: Number(r.id),
        actorId: r.actor_id === null ? null : Number(r.actor_id),
        actorRole: r.actor_role,
        action: r.action,
        target: r.target,
        detail: r.detail,
        createdAt: r.created_at.toISOString(),
      }));
    },
  };
}
