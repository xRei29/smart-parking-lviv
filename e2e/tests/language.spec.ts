import { expect, test } from "@playwright/test";

// The interface can be switched between Ukrainian and English; the choice is remembered.

test("the language switch changes the texts and survives a reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Знайдіть найкращу парковку у Львові",
  );

  // a computer shows UK | EN, a phone shows one button with the other language
  await page.locator('button[lang="en"]:visible').click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Find the best parking in Lviv");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Find the best parking in Lviv");

  await page.locator('button[lang="uk"]:visible').click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Знайдіть найкращу парковку у Львові",
  );
  expect(await page.evaluate(() => window.localStorage.getItem("sp-lang"))).toBeNull();
});
