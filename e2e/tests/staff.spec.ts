import { expect, test } from "@playwright/test";
import {
  DEMO,
  clickPaidSite,
  loginAs,
  logout,
  openMap,
  resetUserData,
  trackErrors,
  withDb,
  zoomToCenter,
} from "./helpers";

let originalWindows: unknown;
let tariffId = 0;

test.beforeAll(async () => {
  await resetUserData();
  // Remember the tariff the test is going to change, to restore it whatever happens.
  const row = await withDb((db) =>
    db.query("SELECT id, paid_windows FROM tariffs WHERE code = 'I'"),
  );
  tariffId = row.rows[0].id;
  originalWindows = row.rows[0].paid_windows;
});
test.afterAll(async () => {
  await withDb((db) =>
    db.query("UPDATE tariffs SET paid_windows = $1::jsonb WHERE id = $2", [
      JSON.stringify(originalWindows),
      tariffId,
    ]),
  );
  await withDb((db) => db.query("DELETE FROM holidays WHERE name LIKE '%(тест)%'"));
  await resetUserData();
});

test("admin changes a tariff, inspector fines an unpaid car, the driver pays with a discount", async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openMap(page);
  await zoomToCenter(page);

  // --- admin: the tariff of zone I is paid all day (so that the test works at any hour) --------
  await loginAs(page, "Адміністратор", DEMO.adminPassword);
  await expect(page).toHaveURL(/\/admin$/);
  const editor = page.getByRole("region", { name: "Тариф I", exact: true });
  await expect(editor).toBeVisible();
  await editor.getByLabel("З", { exact: true }).first().fill("00:00");
  await editor.getByLabel("До", { exact: true }).first().fill("23:59");
  await editor.getByRole("button", { name: "Зберегти" }).click();
  await expect(editor.getByText("Збережено")).toBeVisible();
  const saved = await withDb((db) =>
    db.query("SELECT paid_windows FROM tariffs WHERE id = $1", [tariffId]),
  );
  expect(saved.rows[0].paid_windows).toEqual([
    { days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "23:59" },
  ]);

  // a wrong value is explained on the screen and not sent
  await editor.getByLabel("Ставка, грн/год").fill("-5");
  await editor.getByRole("button", { name: "Зберегти" }).click();
  await expect(editor.getByRole("alert")).toContainText("Ставка: число від 0 до 1000");
  await editor.getByLabel("Ставка, грн/год").fill("45");

  // holidays: add, see, remove
  await page.getByRole("tab", { name: "Свята" }).click();
  await page.getByLabel("Дата", { exact: true }).fill("2026-12-25");
  await page.getByLabel("Назва", { exact: true }).fill("Різдво (тест)");
  await page.getByRole("button", { name: "Додати свято" }).click();
  await expect(page.getByText("Різдво (тест)")).toBeVisible();
  await page.getByRole("button", { name: /Видалити свято Різдво/ }).click();
  await expect(page.getByText("Різдво (тест)")).toHaveCount(0);

  await page.getByRole("tab", { name: "Статистика" }).click();
  await expect(page.getByText("Запитів планувальника за 24 год")).toBeVisible();
  await logout(page);

  // --- inspector: pick the site on the map, check the plate, write a fine ----------------------
  await loginAs(page, "Інспектор", DEMO.inspectorPassword);
  await expect(page).toHaveURL(/\/inspector$/);
  await zoomToCenter(page);
  await clickPaidSite(page, "I");
  await expect(page.getByText(/Перевіряємо майданчик/)).toBeVisible();

  await page.getByLabel("Номерний знак").fill("ка 5555 вм");
  await page.getByRole("button", { name: "Перевірити" }).click();
  const verdict = page.getByRole("status").filter({ hasText: "Не сплачено" });
  await expect(verdict).toBeVisible();
  await expect(verdict).toContainText("KA5555BM");

  await page.getByRole("button", { name: "Виписати постанову" }).click();
  await page.getByRole("button", { name: /Підтвердити/ }).click();
  await expect(page.getByText(/виписано: 400/)).toBeVisible();
  await page.getByRole("button", { name: "Перевірити" }).click();
  await expect(page.getByText("Несплачених штрафів: 1")).toBeVisible();
  await logout(page);

  // --- driver: registers the car that was fined and pays half of the fine ----------------------
  await loginAs(page, "Водій");
  await page.getByRole("link", { name: "Гараж" }).click();
  await page.getByLabel("Номерний знак").fill("KA5555BM");
  await page.getByRole("button", { name: "Додати авто" }).click();
  await expect(page.getByText("Активне")).toBeVisible();

  await page.getByRole("link", { name: "Штрафи" }).click();
  await expect(page.getByText("До сплати: 200 грн")).toBeVisible();
  await expect(page.getByText(/Знижка 50% діє до/)).toBeVisible();
  await page.getByRole("button", { name: /Сплатити 200/ }).click();
  await expect(page.getByText("Не сплачено")).toHaveCount(0);

  const fine = await withDb((db) => db.query("SELECT status FROM fines"));
  expect(fine.rows).toEqual([{ status: "PAID" }]);
  expect(errors).toEqual([]);
});

test("roles are separated in the interface and on the server", async ({ page }) => {
  await openMap(page, "/admin");
  // no sign-in: the form asks for the administrator
  await expect(page.getByText("Потрібен вхід")).toBeVisible();

  // a driver gets an explanation and a way to switch, and the server refuses the data
  await page.getByRole("radio", { name: /Водій/ }).click();
  await page.getByRole("button", { name: "Увійти як демо-водій" }).click();
  await expect(page.getByRole("alert")).toContainText("Цей розділ для ролі «Адміністратор»");
  await expect(page.getByRole("button", { name: "Вийти й увійти під іншою роллю" })).toBeVisible();

  const forbidden = await page.request.get("/api/admin/tariffs");
  expect(forbidden.status()).toBe(403);
  const inspector = await page.request.get("/api/inspector/check?plate=AA0001BB");
  expect(inspector.status()).toBe(403);

  await page.getByRole("button", { name: "Вийти й увійти під іншою роллю" }).click();
  const anonymous = await page.request.get("/api/admin/tariffs");
  expect(anonymous.status()).toBe(401);

  // a wrong password is refused with a readable message
  await page.getByRole("radio", { name: /Адміністратор/ }).click();
  await page.getByLabel("Пароль").fill("wrong-password");
  await page.getByRole("button", { name: /^Увійти/ }).click();
  await expect(page.getByRole("alert")).toContainText("Невірний пароль");
});
