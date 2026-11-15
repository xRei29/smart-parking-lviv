import { expect, test, type Page } from "@playwright/test";
import * as OTPAuth from "otpauth";
import { DEMO, loginAs, logout, resetUserData, withDb } from "./helpers";

// Two-factor sign-in of the staff (TOTP) and the log of what the staff did.

test.beforeEach(resetUserData);
test.afterAll(resetUserData);

/** The code an authenticator app would show now for this key. */
const codeFor = (secret: string): string =>
  new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30 }).generate();

async function demoPanel(page: Page) {
  await page.goto("/login");
  return page.getByRole("region", { name: "Демо-доступ" });
}

test("the inspector turns on two-factor sign-in and then needs the code", async ({ page }) => {
  await loginAs(page, "Інспектор", DEMO.inspectorPassword);
  await expect(page).toHaveURL(/\/inspector$/);

  // set up: the key is shown, the first code from the "app" switches it on
  await page.goto("/security");
  await expect(page.getByText("Вимкнено")).toBeVisible();
  await page.getByRole("button", { name: "Налаштувати" }).click();
  await expect(page.getByRole("img", { name: /QR-код/ })).toBeVisible();
  const secret = (await page.locator("p.font-mono").first().textContent())!.trim();
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);

  await page.getByLabel("Код із застосунку").fill("000000");
  await page.getByRole("button", { name: "Увімкнути" }).click();
  await expect(page.getByRole("alert")).toContainText("Невірний код");

  await page.getByLabel("Код із застосунку").fill(codeFor(secret));
  await page.getByRole("button", { name: "Увімкнути" }).click();
  await expect(page.getByText("Резервні коди")).toBeVisible();
  const recovery = (await page.locator("ul.font-mono li").allTextContents()).map((c) => c.trim());
  expect(recovery).toHaveLength(8);

  // the secret is stored encrypted
  const stored = await withDb((db) =>
    db.query("SELECT totp_secret_enc, totp_enabled FROM users WHERE login = 'inspector'"),
  );
  expect(stored.rows[0].totp_enabled).toBe(true);
  expect(stored.rows[0].totp_secret_enc).not.toContain(secret);

  await logout(page);

  // the password alone is not enough any more
  let demo = await demoPanel(page);
  await demo.getByRole("radio", { name: /Інспектор/ }).click();
  await demo.getByLabel("Пароль").fill(DEMO.inspectorPassword);
  await demo.getByRole("button", { name: /^Увійти/ }).click();
  await expect(page.getByRole("heading", { name: "Підтвердіть вхід" })).toBeVisible();
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel("Код підтвердження").fill("111111");
  await page.getByRole("button", { name: "Підтвердити" }).click();
  await expect(page.getByRole("alert")).toContainText("Невірний код");

  await page.getByLabel("Код підтвердження").fill(codeFor(secret));
  await page.getByRole("button", { name: "Підтвердити" }).click();
  await expect(page).toHaveURL(/\/inspector$/);
  await logout(page);

  // a recovery code works once
  demo = await demoPanel(page);
  await demo.getByRole("radio", { name: /Інспектор/ }).click();
  await demo.getByLabel("Пароль").fill(DEMO.inspectorPassword);
  await demo.getByRole("button", { name: /^Увійти/ }).click();
  await page.getByLabel("Код підтвердження").fill(recovery[0]!);
  await page.getByRole("button", { name: "Підтвердити" }).click();
  await expect(page).toHaveURL(/\/inspector$/);

  // switching it off needs a code too
  await page.goto("/security");
  await expect(page.getByText("Увімкнено")).toBeVisible();
  await page.getByLabel(/Щоб вимкнути/).fill(codeFor(secret));
  await page.getByRole("button", { name: "Вимкнути" }).click();
  await expect(page.getByText("Вимкнено")).toBeVisible();
  await logout(page);

  // the administrator sees the story in the log
  await loginAs(page, "Адміністратор", DEMO.adminPassword);
  await page.getByRole("tab", { name: "Журнал" }).click();
  await expect(page.getByText("Увімкнено двоетапний вхід")).toBeVisible();
  await expect(page.getByText("Вимкнено двоетапний вхід")).toBeVisible();
  await expect(page.getByText("Невірний код підтвердження").first()).toBeVisible();
  await expect(page.getByText("Вхід персоналу").first()).toBeVisible();
});

test("a driver has no security page", async ({ page }) => {
  await loginAs(page, "Водій");
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/security");
  await expect(page).toHaveURL(/\/app$/);
});
