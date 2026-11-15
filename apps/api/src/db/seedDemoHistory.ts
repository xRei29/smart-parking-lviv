import { type Kysely, sql } from "kysely";
import type { DataProtector } from "../security/crypto.js";
import type { Database } from "./client.js";

// DEMO history of the last 30 days: completed parking sessions with their paid orders and
// payments, and fines that cluster at a few sites. It makes the administrator's charts and the
// heat map of violations show something. Everything it writes can be recognised (`demo-` keys,
// the `[demo]` note, the demo vehicles) and is removed and made again on every run.

const DEMO_PLATES = [
  "KA1001DM",
  "KA1002DM",
  "KA1003DM",
  "KA1004DM",
  "KA1005DM",
  "KA1006DM",
  "KA1007DM",
  "KA1008DM",
];
const NOTE = "[demo]";
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** A small repeatable random generator: the same demo data every time. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DemoHistorySummary {
  sessions: number;
  fines: number;
  finesPaid: number;
}

export async function seedDemoHistory(
  db: Kysely<Database>,
  protector: DataProtector,
  now: Date = new Date(),
): Promise<DemoHistorySummary> {
  const one = async <T>(query: ReturnType<typeof sql<T>>) => (await query.execute(db)).rows[0];

  const driver = await one(
    sql<{ id: string }>`SELECT id::text AS id FROM users WHERE login = 'driver'`,
  );
  const inspector = await one(
    sql<{ id: string }>`SELECT id::text AS id FROM users WHERE login = 'inspector'`,
  );
  if (!driver || !inspector) {
    throw new Error("The demo driver and inspector do not exist: run `pnpm db:seed` first.");
  }
  const driverId = Number(driver.id);
  const inspectorId = Number(inspector.id);

  // ---- the vehicles of the demo (created once, owned by the demo driver) --------------------
  const vehicleIds: number[] = [];
  for (const plate of DEMO_PLATES) {
    const hash = protector.plateHash(plate);
    await sql`
      INSERT INTO vehicles (plate_hash, plate_enc)
      VALUES (${hash}, ${protector.encrypt(plate)})
      ON CONFLICT (plate_hash) DO NOTHING`.execute(db);
    const vehicle = await one(
      sql<{ id: string }>`SELECT id::text AS id FROM vehicles WHERE plate_hash = ${hash}`,
    );
    const id = Number(vehicle!.id);
    vehicleIds.push(id);
    await sql`
      INSERT INTO user_vehicles (user_id, vehicle_id, role, is_active)
      SELECT ${driverId}, ${id}, 'OWNER', false
      WHERE NOT EXISTS (SELECT 1 FROM user_vehicles WHERE vehicle_id = ${id})`.execute(db);
  }

  // ---- remove the previous demo history -------------------------------------------------------
  const ids = sql.val(vehicleIds);
  await sql`DELETE FROM payments WHERE idempotency_key LIKE 'demo-%'`.execute(db);
  await sql`DELETE FROM fines WHERE vehicle_id = ANY(${ids})`.execute(db);
  await sql`DELETE FROM parking_orders WHERE vehicle_id = ANY(${ids})`.execute(db);
  await sql`DELETE FROM parking_sessions WHERE vehicle_id = ANY(${ids})`.execute(db);

  // ---- paid sites, with the rate of their tariff ------------------------------------------------
  const sites = (
    await sql<{ id: string; rate: string; zone: string }>`
      SELECT s.id::text AS id, t.rate_uah_per_hour AS rate, z.code AS zone
      FROM parking_sites s
      JOIN tariff_zones z ON z.id = s.tariff_zone_id
      JOIN tariffs t ON t.id = z.tariff_id
      ORDER BY s.id`.execute(db)
  ).rows.map((r) => ({ id: Number(r.id), rate: Number(r.rate), zone: r.zone }));
  if (sites.length < 10) throw new Error("Too few paid sites: run `pnpm db:seed` first.");
  // about thirty sites spread over all zones
  const pool = sites.filter((_, index) => index % Math.ceil(sites.length / 30) === 0);

  const rand = random(20261115);
  const pick = <T>(list: T[]): T => list[Math.floor(rand() * list.length)]!;

  // ---- sessions bought through paid orders ------------------------------------------------------
  let key = 0;
  let sessions = 0;
  const today = new Date(now.getTime());
  for (let back = 29; back >= 0; back--) {
    const day = new Date(today.getTime() - back * DAY_MS);
    const weekend = [0, 6].includes(day.getUTCDay());
    const count = weekend ? 3 + Math.floor(rand() * 3) : 7 + Math.floor(rand() * 7);
    for (let i = 0; i < count; i++) {
      const site = pick(pool);
      const vehicleId = pick(vehicleIds);
      const hours = 1 + Math.floor(rand() * 4);
      const startHour = 8 + Math.floor(rand() * 10);
      const startedAt = new Date(
        Date.UTC(
          day.getUTCFullYear(),
          day.getUTCMonth(),
          day.getUTCDate(),
          startHour - 3,
          Math.floor(rand() * 60),
        ),
      );
      if (startedAt.getTime() > now.getTime() - HOUR_MS) continue; // nothing in the future
      const paidUntil = new Date(startedAt.getTime() + hours * HOUR_MS);
      const amount = Math.round(site.rate * hours * 100) / 100;

      const order = await one(
        sql<{ id: string }>`
          INSERT INTO parking_orders (user_id, vehicle_id, site_id, duration_min, amount_uah, status,
                                      expires_at, created_at, paid_at, applied_at)
          VALUES (${driverId}, ${vehicleId}, ${site.id}, ${hours * 60}, ${amount}, 'PAID',
                  ${new Date(startedAt.getTime() + 900_000)}, ${startedAt}, ${startedAt}, ${startedAt})
          RETURNING id::text AS id`,
      );
      const session = await one(
        sql<{ id: string }>`
          INSERT INTO parking_sessions (user_id, vehicle_id, site_id, started_at, stopped_at, status,
                                        paid_until, fee_uah)
          VALUES (${driverId}, ${vehicleId}, ${site.id}, ${startedAt}, ${paidUntil}, 'COMPLETED',
                  ${paidUntil}, ${amount})
          RETURNING id::text AS id`,
      );
      await sql`UPDATE parking_orders SET session_id = ${Number(session!.id)} WHERE id = ${Number(order!.id)}`.execute(
        db,
      );
      key += 1;
      await sql`
        INSERT INTO payments (user_id, target_type, target_id, amount_uah, status, idempotency_key,
                              request_hash, provider_ref, card_brand, card_last4, created_at, updated_at)
        VALUES (${driverId}, 'order', ${Number(order!.id)}, ${amount}, 'SUCCEEDED', ${`demo-order-${key}`},
                'demo', ${`fake_demo_${key}`}, 'visa', '4242', ${startedAt}, ${startedAt})`.execute(
        db,
      );
      sessions += 1;
    }
  }

  // ---- fines: most of them at a few "hot" sites ----------------------------------------------------
  const hot = pool.slice(0, 4);
  let fines = 0;
  let finesPaid = 0;
  for (let n = 0; n < 28; n++) {
    const site = rand() < 0.7 ? pick(hot) : pick(pool);
    const vehicleId = pick(vehicleIds);
    const issuedAt = new Date(now.getTime() - Math.floor(rand() * 29 * DAY_MS) - 2 * HOUR_MS);
    const dueAt = new Date(issuedAt.getTime() + 30 * DAY_MS);
    const paid = rand() < 0.45 && issuedAt.getTime() < now.getTime() - 3 * DAY_MS;
    const amount = rand() < 0.75 ? 400 : 600;
    const fine = await one(
      sql<{ id: string }>`
        INSERT INTO fines (vehicle_id, inspector_id, site_id, issued_at, due_at, amount_uah, status, note)
        VALUES (${vehicleId}, ${inspectorId}, ${site.id}, ${issuedAt}, ${dueAt}, ${amount},
                ${paid ? "PAID" : "ISSUED"}, ${NOTE})
        RETURNING id::text AS id`,
    );
    fines += 1;
    if (paid) {
      finesPaid += 1;
      const paidAt = new Date(issuedAt.getTime() + 2 * DAY_MS);
      await sql`
        INSERT INTO payments (user_id, target_type, target_id, amount_uah, status, idempotency_key,
                              request_hash, provider_ref, card_brand, card_last4, created_at, updated_at)
        VALUES (${driverId}, 'fine', ${Number(fine!.id)}, ${amount / 2}, 'SUCCEEDED',
                ${`demo-fine-${n}`}, 'demo', ${`fake_demo_fine_${n}`}, 'visa', '4242', ${paidAt}, ${paidAt})`.execute(
        db,
      );
    }
  }

  return { sessions, fines, finesPaid };
}
