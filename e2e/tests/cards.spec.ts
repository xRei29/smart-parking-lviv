import { expect, test } from "@playwright/test";
import {
  clickPaidSite,
  loginAs,
  makeAlwaysPaid,
  payWithCard,
  resetUserData,
  withDb,
  zoomToCenter,
} from "./helpers";

// Saved cards: "remember this card" at a payment, paying with it, and removing it.

let restoreTariffs: () => Promise<void>;
test.beforeAll(async () => {
  restoreTariffs = await makeAlwaysPaid();
});
test.afterAll(async () => {
  await restoreTariffs();
  await resetUserData();
});
test.beforeEach(resetUserData);

test("a card is remembered after a payment and used for the next one", async ({ page }) => {
  await loginAs(page, "Водій");
  await expect(page).toHaveURL(/\/app$/);
  await page.request.post("/api/vehicles", { data: { plate: "KA7777BM" } });

  await page.goto("/app/payments");
  await expect(page.getByText("Збережених карток немає")).toBeVisible();

  // the first payment: buying parking time with a new card, remembered
  await page.goto("/map");
  await page.waitForFunction(() => Boolean(window.__smartParkingMap?.loaded()));
  await zoomToCenter(page);
  await clickPaidSite(page);
  await page
    .getByTestId("site-card")
    .getByRole("button", { name: /Сплатити .* і почати/ })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Запам'ятати картку").check();
  await payWithCard(page, "4242 4242 4242 4242");
  await expect(dialog.getByRole("status")).toContainText("Оплата успішна");
  await dialog.getByRole("button", { name: "Готово" }).click();
  await expect(page).toHaveURL(/\/app\/session$/);

  // the second payment (more time): the saved card is chosen at once, no card number is typed
  await page.getByRole("button", { name: /Подовжити й сплатити/ }).click();
  await expect(dialog.getByRole("radio", { name: /4242/ })).toHaveAttribute("aria-checked", "true");
  await dialog.getByRole("button", { name: /Сплатити/ }).click();
  await expect(dialog.getByRole("status")).toContainText("Оплата успішна");
  await expect(dialog).toContainText("•••• 4242");
  await dialog.getByRole("button", { name: "Готово" }).click();

  // the database keeps no card number: a token, the brand and the last 4 digits
  const rows = await withDb((db) => db.query("SELECT brand, last4 FROM saved_cards"));
  expect(rows.rows).toEqual([{ brand: "visa", last4: "4242" }]);

  // the card is listed with the payments, and can be removed
  await page.goto("/app/payments");
  await expect(page.getByText("•••• 4242").first()).toBeVisible();
  await page.getByRole("button", { name: /Видалити картку/ }).click();
  await expect(page.getByText("Збережених карток немає")).toBeVisible();
});
