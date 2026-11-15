import { describe, expect, it } from "vitest";
import type { CardsRepo, SavedCardRow } from "./repo.js";
import { createCardsService, MAX_SAVED_CARDS } from "./service.js";

/** In-memory repository with the same rules as the SQL. */
function memoryRepo(): CardsRepo {
  const cards = new Map<number, SavedCardRow & { userId: number }>();
  let nextId = 1;
  const ofUser = (userId: number) =>
    [...cards.values()].filter((c) => c.userId === userId).sort((a, b) => a.id - b.id);
  return {
    list: async (userId) =>
      ofUser(userId).sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.id - b.id),
    get: async (userId, id) => {
      const card = cards.get(id);
      return card && card.userId === userId ? card : null;
    },
    save: async (userId, card) => {
      const same = ofUser(userId).find((c) => c.brand === card.brand && c.last4 === card.last4);
      if (same) {
        same.token = card.token;
        return same;
      }
      const row = { id: nextId++, userId, ...card, isDefault: ofUser(userId).length === 0 };
      cards.set(row.id, row);
      return row;
    },
    remove: async (userId, id) => {
      const card = cards.get(id);
      if (!card || card.userId !== userId) return false;
      cards.delete(id);
      const first = ofUser(userId)[0];
      if (card.isDefault && first) first.isDefault = true;
      return true;
    },
    makeDefault: async (userId, id) => {
      if (!(await (async () => cards.get(id)?.userId === userId)())) return false;
      for (const c of ofUser(userId)) c.isDefault = c.id === id;
      return true;
    },
  };
}

const visa = (last4: string) => ({ token: `tok_${last4}`, brand: "visa" as const, last4 });

describe("cards service", () => {
  it("the first card is the default, the same card is saved once, the token is never shown", async () => {
    const service = createCardsService({ repo: memoryRepo() });
    const first = await service.save(1, visa("4242"));
    expect(first).toEqual({ id: 1, brand: "visa", last4: "4242", isDefault: true });
    await service.save(1, visa("4242"));
    await service.save(1, { token: "tok_5", brand: "mastercard", last4: "4444" });
    const { cards } = await service.overview(1);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({ last4: "4242", isDefault: true });
    expect(JSON.stringify(cards)).not.toContain("tok_");
  });

  it("allows only a few cards", async () => {
    const service = createCardsService({ repo: memoryRepo() });
    for (let i = 0; i < MAX_SAVED_CARDS; i++) await service.save(1, visa(`000${i}`));
    await expect(service.save(1, visa("9999"))).rejects.toMatchObject({ code: "card_limit" });
    // an already saved card is not a new one
    await expect(service.save(1, visa("0000"))).resolves.toBeTruthy();
  });

  it("a driver can use only their own cards", async () => {
    const service = createCardsService({ repo: memoryRepo() });
    const card = await service.save(1, visa("4242"));
    await expect(service.resolve(2, card.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.remove(2, card.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.resolve(1, card.id)).resolves.toMatchObject({ token: "tok_4242" });
  });

  it("another card becomes the default when the default one is removed", async () => {
    const service = createCardsService({ repo: memoryRepo() });
    const a = await service.save(1, visa("1111"));
    await service.save(1, visa("2222"));
    await service.remove(1, a.id);
    expect((await service.overview(1)).cards).toEqual([
      expect.objectContaining({ last4: "2222", isDefault: true }),
    ]);
  });
});
