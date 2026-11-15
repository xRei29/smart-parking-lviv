import { ApiError, notFound } from "../../errors.js";
import type { CardBrand, CardsRepo, SavedCardRow } from "./repo.js";

/** What the driver sees: never the token. */
export interface SavedCardView {
  id: number;
  brand: CardBrand;
  last4: string;
  isDefault: boolean;
}

export interface CardsOverview {
  cards: SavedCardView[];
}

export const MAX_SAVED_CARDS = 5;

export interface CardsService {
  overview(userId: number): Promise<CardsOverview>;
  save(
    userId: number,
    card: { token: string; brand: CardBrand; last4: string },
  ): Promise<SavedCardView>;
  remove(userId: number, id: number): Promise<void>;
  makeDefault(userId: number, id: number): Promise<void>;
  /** For the payment service: the token of the driver's own card (not found for another's). */
  resolve(userId: number, id: number): Promise<SavedCardRow>;
}

const present = ({ id, brand, last4, isDefault }: SavedCardRow): SavedCardView => ({
  id,
  brand,
  last4,
  isDefault,
});

export function createCardsService(deps: { repo: CardsRepo }): CardsService {
  const { repo } = deps;
  return {
    async overview(userId) {
      return { cards: (await repo.list(userId)).map(present) };
    },

    async save(userId, card) {
      const existing = await repo.list(userId);
      const isNew = !existing.some((c) => c.brand === card.brand && c.last4 === card.last4);
      if (isNew && existing.length >= MAX_SAVED_CARDS) {
        throw new ApiError(409, "card_limit", `Можна зберегти до ${MAX_SAVED_CARDS} карток`);
      }
      return present(await repo.save(userId, card));
    },

    async remove(userId, id) {
      if (!(await repo.remove(userId, id))) throw notFound("Картку");
    },

    async makeDefault(userId, id) {
      if (!(await repo.makeDefault(userId, id))) throw notFound("Картку");
    },

    async resolve(userId, id) {
      const card = await repo.get(userId, id);
      if (!card) throw notFound("Картку");
      return card;
    },
  };
}
