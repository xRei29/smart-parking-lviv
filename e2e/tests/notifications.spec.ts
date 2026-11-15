import { expect, test } from "@playwright/test";
import { loginAs, resetUserData, withDb } from "./helpers";

// The bell of the driver: a counter, the texts, and "read" when the bell is closed.

test.beforeEach(resetUserData);
test.afterAll(resetUserData);

test("the bell shows reminders and marks them read", async ({ page }) => {
  await loginAs(page, "Водій");
  await expect(page).toHaveURL(/\/app$/);
  await page.getByRole("button", { name: "Сповіщення" }).click();
  await expect(page.getByText("Нових сповіщень немає.")).toBeVisible();
  await page.keyboard.press("Escape");

  await withDb((db) =>
    db.query(
      `INSERT INTO notifications (user_id, kind, session_id, data)
       SELECT id, 'expiring', NULL, '{"siteName":"вул. Руська","leftMin":7}'::jsonb
       FROM users WHERE login = 'driver'`,
    ),
  );

  // the bell polls the server; a reload makes the test quick
  await page.reload();
  const bell = page.getByRole("button", { name: /Сповіщення, нових: 1/ });
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(page.getByText("вул. Руська: оплачений час закінчиться за 7 хв.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Подовжити" })).toBeVisible();

  // closing the bell marks everything as read
  await bell.click();
  await expect(page.getByRole("button", { name: "Сповіщення", exact: true })).toBeVisible();
  const unread = await withDb((db) =>
    db.query("SELECT count(*)::int AS n FROM notifications WHERE read_at IS NULL"),
  );
  expect(unread.rows[0].n).toBe(0);
});
