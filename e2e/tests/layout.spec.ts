import { expect, test, type Page } from "@playwright/test";
import { loginAs, openMap, resetUserData, DEMO } from "./helpers";

// Adaptive layout (PLAN section 9): no horizontal scrolling, touch targets of at least 44 px.
// The same checks run in the "desktop" (1280 px) and "mobile" (390 px) projects.

const MIN_TARGET_PX = 43.5; // 44 px minus rounding

async function expectComfortableLayout(page: Page, label: string): Promise<void> {
  const problems = await page.evaluate((min) => {
    const found: string[] = [];
    const wide = document.documentElement.scrollWidth - window.innerWidth;
    if (wide > 1) found.push(`horizontal scroll: ${wide}px`);
    const aside = document.querySelector("aside");
    if (aside && aside.scrollWidth > aside.clientWidth + 1) {
      found.push(`the panel scrolls sideways: ${aside.scrollWidth - aside.clientWidth}px`);
    }
    const targets = aside?.querySelectorAll<HTMLElement>(
      "button, a, summary, [role=radio], [role=tab]",
    );
    for (const element of targets ?? []) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue; // not visible
      if (box.height < min) {
        found.push(
          `too small (${Math.round(box.height)}px high): ${element.textContent?.trim().slice(0, 40) || element.getAttribute("aria-label")}`,
        );
      }
    }
    return found;
  }, MIN_TARGET_PX);
  expect(problems, label).toEqual([]);
}

test("the map page and the sign-in form fit the screen", async ({ page }) => {
  await openMap(page);
  await expectComfortableLayout(page, "planner");
  await page.getByRole("link", { name: "Увійти" }).click();
  await expectComfortableLayout(page, "login");
  await page.getByRole("radio", { name: /Інспектор/ }).click();
  await expectComfortableLayout(page, "login with a password");
});

test("the driver's screens fit the screen", async ({ page }) => {
  await resetUserData();
  await openMap(page, "/vehicles");
  await page.getByRole("button", { name: "Увійти як демо-водій" }).click();
  await expect(page.getByRole("heading", { name: "Мій гараж" })).toBeVisible();
  await expectComfortableLayout(page, "garage");
  for (const [link, heading] of [
    ["Сесія", "Паркувальна сесія"],
    ["Платежі", "До сплати"],
    ["Штрафи", "Мої штрафи"],
  ] as const) {
    await page.getByRole("link", { name: link }).click();
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expectComfortableLayout(page, link);
  }
});

test("the staff screens fit the screen", async ({ page }) => {
  await openMap(page);
  await loginAs(page, "Адміністратор", DEMO.adminPassword);
  await expect(page.getByRole("region", { name: "Тариф I", exact: true })).toBeVisible();
  await expectComfortableLayout(page, "admin tariffs");
  for (const tab of ["Свята", "Статистика"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expectComfortableLayout(page, `admin ${tab}`);
  }
  await page.getByRole("button", { name: "Вийти" }).first().click();
  await loginAs(page, "Інспектор", DEMO.inspectorPassword);
  await expect(page.getByRole("heading", { name: "Перевірка авто" })).toBeVisible();
  await page.getByLabel("Номерний знак").fill("AA0001BB");
  await page.getByRole("button", { name: "Перевірити" }).click();
  await expect(page.getByRole("status").filter({ hasText: "AA0001BB" })).toBeVisible();
  await expectComfortableLayout(page, "inspector verdict");
});
