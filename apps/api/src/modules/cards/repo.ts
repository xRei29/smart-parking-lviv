import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export type CardBrand = "visa" | "mastercard" | "other";

export interface SavedCardRow {
  id: number;
  token: string;
  brand: CardBrand;
  last4: string;
  isDefault: boolean;
}

export interface CardsRepo {
  list(userId: number): Promise<SavedCardRow[]>;
  get(userId: number, id: number): Promise<SavedCardRow | null>;
  /** Saves the card (the same brand and last 4 digits are saved once; the token is refreshed). */
  save(
    userId: number,
    card: { token: string; brand: CardBrand; last4: string },
  ): Promise<SavedCardRow>;
  remove(userId: number, id: number): Promise<boolean>;
  makeDefault(userId: number, id: number): Promise<boolean>;
}

interface RawCard {
  id: string;
  token: string;
  brand: CardBrand;
  last4: string;
  is_default: boolean;
}

const toCard = (r: RawCard): SavedCardRow => ({
  id: Number(r.id),
  token: r.token,
  brand: r.brand,
  last4: r.last4,
  isDefault: r.is_default,
});

const COLUMNS = sql`id::text AS id, token, brand, last4, is_default`;

export function createCardsRepo(db: Kysely<Database>): CardsRepo {
  return {
    async list(userId) {
      const result = await sql<RawCard>`
        SELECT ${COLUMNS} FROM saved_cards WHERE user_id = ${userId}
        ORDER BY is_default DESC, id`.execute(db);
      return result.rows.map(toCard);
    },

    async get(userId, id) {
      const result = await sql<RawCard>`
        SELECT ${COLUMNS} FROM saved_cards WHERE user_id = ${userId} AND id = ${id}`.execute(db);
      return result.rows[0] ? toCard(result.rows[0]) : null;
    },

    async save(userId, card) {
      return db.transaction().execute(async (trx) => {
        const has = await sql<{ n: string }>`
          SELECT count(*) AS n FROM saved_cards WHERE user_id = ${userId}`.execute(trx);
        const inserted = await sql<RawCard>`
          INSERT INTO saved_cards (user_id, token, brand, last4, is_default)
          VALUES (${userId}, ${card.token}, ${card.brand}, ${card.last4}, ${Number(has.rows[0]!.n) === 0})
          ON CONFLICT ON CONSTRAINT saved_cards_card_uq DO UPDATE SET token = EXCLUDED.token
          RETURNING ${COLUMNS}`.execute(trx);
        return toCard(inserted.rows[0]!);
      });
    },

    async remove(userId, id) {
      return db.transaction().execute(async (trx) => {
        const deleted = await sql<{ is_default: boolean }>`
          DELETE FROM saved_cards WHERE user_id = ${userId} AND id = ${id}
          RETURNING is_default`.execute(trx);
        if (!deleted.rows[0]) return false;
        if (deleted.rows[0].is_default) {
          // another card takes the place of the default one
          await sql`
            UPDATE saved_cards SET is_default = true
            WHERE id = (SELECT id FROM saved_cards WHERE user_id = ${userId} ORDER BY id LIMIT 1)`.execute(
            trx,
          );
        }
        return true;
      });
    },

    async makeDefault(userId, id) {
      return db.transaction().execute(async (trx) => {
        const exists = await sql`
          SELECT 1 FROM saved_cards WHERE user_id = ${userId} AND id = ${id}`.execute(trx);
        if (exists.rows.length === 0) return false;
        await sql`UPDATE saved_cards SET is_default = (id = ${id}) WHERE user_id = ${userId}`.execute(
          trx,
        );
        return true;
      });
    },
  };
}
