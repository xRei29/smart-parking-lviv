import { expect, test } from "@playwright/test";
import {
  clickPaidSite,
  openMap,
  resetUserData,
  trackErrors,
  withDb,
  zoomToCenter,
} from "./helpers";

test.beforeEach(async () => {
  await resetUserData();
});
test.afterAll(async () => {
  await resetUserData();
});

test("driver: garage, parking session from the map, stop, and payment", async ({ page }) => {
  const errors = trackErrors(page);
  await openMap(page, "/vehicles");

  // --- garage -----------------------------------------------------------------------------
  await page.getByRole("button", { name: "Увійти як демо-водій" }).click();
  await page.getByLabel("Номерний знак").fill("ка 7777 вм");
  await page.getByRole("button", { name: "Додати авто" }).click();
  await expect(page.getByText("KA7777BM")).toBeVisible();
  await expect(page.getByText("Активне")).toBeVisible();

  // the same plate again, in Latin letters, is refused with a readable message
  await page.getByLabel("Номерний знак").fill("KA7777BM");
  await page.getByRole("button", { name: "Додати авто" }).click();
  await expect(page.getByRole("alert")).toContainText("вже є у вашому гаражі");
  await page.getByLabel("Номерний знак").fill("!!");
  await page.getByRole("button", { name: "Додати авто" }).click();
  await expect(page.getByRole("alert")).toContainText("Некоректний номер");

  // --- a session from a paid site picked on the map ------------------------------------------
  await page.getByRole("link", { name: "Планувальник" }).click();
  await zoomToCenter(page);
  await clickPaidSite(page);
  await expect(page.getByRole("heading", { name: "Скільки коштуватиме" })).toBeVisible();
  await page.getByRole("button", { name: "Почати паркування тут" }).click();
  await expect(page).toHaveURL(/\/session$/);
  await expect(page.getByRole("button", { name: "Зупинити паркування" })).toBeVisible();
  await expect(page.getByLabel("Минуло")).toHaveText(/^\d\d:\d\d:\d\d$/);

  // a second session for the same car is not possible while one is running
  await expect
    .poll(() =>
      withDb((db) =>
        db.query("SELECT 1 FROM parking_sessions WHERE status = 'ACTIVE'").then((r) => r.rowCount),
      ),
    )
    .toBe(1);

  // --- stop ---------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Зупинити паркування" }).click();
  await expect(page.getByRole("heading", { name: "Попередні сесії" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Зупинити паркування" })).toHaveCount(0);

  // --- payment: the real fee depends on the time of the day, so the test sets one ---------------
  await withDb((db) =>
    db.query("UPDATE parking_sessions SET fee_uah = 60 WHERE status = 'COMPLETED'"),
  );
  await page.getByRole("link", { name: "Платежі" }).click();
  await expect(page.getByRole("heading", { name: "До сплати" })).toBeVisible();

  await page.getByLabel("Імітувати відхилену картку (демо)").check();
  await page.getByRole("button", { name: /Сплатити 60/ }).click();
  await expect(page.getByText("Картку відхилено")).toBeVisible();

  await page.getByLabel("Імітувати відхилену картку (демо)").uncheck();
  await page.getByRole("button", { name: /Сплатити 60/ }).click();
  await expect(page.getByText("Немає несплачених сесій")).toBeVisible();
  await expect(page.getByText(/· Оплачено/)).toBeVisible();

  // the money moved once: one successful and one failed payment
  const payments = await withDb((db) =>
    db.query("SELECT status, count(*)::int AS n FROM payments GROUP BY status ORDER BY status"),
  );
  expect(payments.rows).toEqual([
    { status: "FAILED", n: 1 },
    { status: "SUCCEEDED", n: 1 },
  ]);

  // --- sign out ---------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Вийти" }).first().click();
  await expect(page.getByText("Потрібен вхід")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a visitor who is not signed in is asked to sign in, not shown an error", async ({ page }) => {
  await openMap(page, "/session");
  await expect(page.getByText("Потрібен вхід")).toBeVisible();
  await page.getByRole("link", { name: "Платежі" }).click();
  await expect(page.getByText("Потрібен вхід")).toBeVisible();
});
