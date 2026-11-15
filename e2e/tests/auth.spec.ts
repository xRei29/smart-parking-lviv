import { expect, test } from "@playwright/test";
import { logout, trackErrors, withDb } from "./helpers";

// The start page, registration and sign-in with e-mail and password.

const EMAIL = "e2e-olena@example.com";
const PASSWORD = "long-enough-1";

async function removeTestUsers(): Promise<void> {
  await withDb((db) => db.query("DELETE FROM users WHERE login LIKE 'e2e-%@example.com'"));
}
test.beforeEach(removeTestUsers);
test.afterAll(removeTestUsers);

test("start page, registration, sign-out and sign-in with e-mail", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Знайдіть найкращу парковку у Львові" }),
  ).toBeVisible();

  // the map is open to a visitor
  await page.getByRole("link", { name: "Знайти парковку" }).click();
  await expect(page).toHaveURL(/\/map$/);

  // registration: a too short password is stopped by the form, a good one creates the account
  await page.goto("/register");
  await page.getByLabel("Ім'я").fill("Олена Коваль");
  await page.getByLabel("Електронна пошта").fill(EMAIL);
  await page.getByLabel("Пароль").fill("short");
  await page.getByRole("button", { name: "Створити акаунт" }).click();
  await expect(page).toHaveURL(/\/register$/);
  await page.getByLabel("Пароль").fill(PASSWORD);
  await page.getByRole("button", { name: "Створити акаунт" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "Привіт, Олена Коваль!" })).toBeVisible();

  // the password is not stored: only its hash
  const row = await withDb((db) =>
    db.query("SELECT role, password_hash FROM users WHERE login = $1", [EMAIL]),
  );
  expect(row.rows[0].role).toBe("driver");
  expect(row.rows[0].password_hash).toMatch(/^\$argon2/);

  await logout(page);

  // the same e-mail cannot register twice
  await page.goto("/register");
  await page.getByLabel("Ім'я").fill("Хтось інший");
  await page.getByLabel("Електронна пошта").fill(EMAIL);
  await page.getByLabel("Пароль").fill(PASSWORD);
  await page.getByRole("button", { name: "Створити акаунт" }).click();
  await expect(page.getByRole("alert")).toContainText("вже існує");

  // sign in: a wrong password is refused, the right one opens the cabinet
  await page.goto("/login");
  await page.getByLabel("Електронна пошта").fill(EMAIL);
  await page.getByLabel("Пароль", { exact: true }).first().fill("wrong-password");
  await page.getByRole("button", { name: "Увійти", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Невірна пошта або пароль");
  await page.getByLabel("Пароль", { exact: true }).first().fill(PASSWORD);
  await page.getByRole("button", { name: "Увійти", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  expect(errors.filter((e) => !/40[19]|409|401/.test(e))).toEqual([]);
});

test("an address that does not exist shows the 404 page", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { name: "Сторінку не знайдено" })).toBeVisible();
  await page.getByRole("link", { name: "На головну" }).click();
  await expect(page).toHaveURL(/\/$/);
});
