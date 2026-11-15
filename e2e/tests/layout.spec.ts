import { expect, test, type Page } from "@playwright/test";
import { loginAs, logout, openMap, resetUserData, DEMO } from "./helpers";

// Adaptive layout (PLAN section 9): no horizontal scrolling, touch targets of at least 44 px.
// The same checks run in the "desktop" (1280 px) and "mobile" (390 px) projects.

const MIN_TARGET_PX = 43.5; // 44 px minus rounding

async function expectComfortableLayout(page: Page, label: string): Promise<void> {
  const problems = await page.evaluate((min) => {
    const found: string[] = [];
    const wide = document.documentElement.scrollWidth - window.innerWidth;
    if (wide > 1) found.push(`horizontal scroll: ${wide}px`);
    const main = document.querySelector("main");
    if (main && main.scrollWidth > main.clientWidth + 1) {
      found.push(`the page scrolls sideways: ${main.scrollWidth - main.clientWidth}px`);
    }
    // everything the user can press, except the controls drawn by the map library itself
    const targets = document.querySelectorAll<HTMLElement>(
      "button, a, summary, [role=radio], [role=tab], [role=menuitem]",
    );
    for (const element of targets) {
      if (element.closest(".maplibregl-map")) continue;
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

// The same checks in the light and in the dark theme: the dark one must not change the layout.
for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme });

    test("the map page and the sign-in form fit the screen", async ({ page }) => {
      await page.goto("/");
      await expectComfortableLayout(page, "landing");
      await openMap(page);
      await expectComfortableLayout(page, "map");
      await page.goto("/login");
      await expectComfortableLayout(page, "login");
      await page.getByRole("radio", { name: /Інспектор/ }).click();
      await expectComfortableLayout(page, "login with a password");
      await page.goto("/register");
      await expectComfortableLayout(page, "register");
    });

    test("the driver's screens fit the screen", async ({ page }) => {
      await resetUserData();
      await page.goto("/app/vehicles");
      await page.getByRole("button", { name: "Увійти як демо-водій" }).click();
      await expect(page.getByRole("heading", { name: "Мій гараж" })).toBeVisible();
      await expectComfortableLayout(page, "garage");
      for (const [link, heading] of [
        ["Сесія", "Паркувальна сесія"],
        ["Платежі", "Історія платежів"],
        ["Штрафи", "Постанови"],
      ] as const) {
        await page.getByRole("link", { name: link }).click();
        await expect(page.getByRole("heading", { name: heading })).toBeVisible();
        await expectComfortableLayout(page, link);
      }
    });

    test("the staff screens fit the screen", async ({ page }) => {
      await loginAs(page, "Адміністратор", DEMO.adminPassword);
      await expect(page.getByRole("heading", { name: "Адміністрування" })).toBeVisible();
      await expectComfortableLayout(page, "admin overview");
      for (const tab of ["Тарифи", "Свята"]) {
        await page.getByRole("tab", { name: tab }).click();
        await expectComfortableLayout(page, `admin ${tab}`);
      }
      await logout(page);
      await loginAs(page, "Інспектор", DEMO.inspectorPassword);
      await expect(page.getByRole("heading", { name: "Перевірка авто" })).toBeVisible();
      await page.getByLabel("Номерний знак").fill("AA0001BB");
      await page.getByRole("button", { name: "Перевірити" }).click();
      await expect(page.getByRole("status").filter({ hasText: "AA0001BB" })).toBeVisible();
      await expectComfortableLayout(page, "inspector verdict");
    });
  });
}

// The text size (the user menu) must not break the inspector's screen: the map keeps filling the
// space that is left, and nothing runs out of the screen.
for (const scale of ["normal", "large", "xlarge"] as const) {
  test(`the inspector's screen fits at text size "${scale}"`, async ({ page }) => {
    await page.addInitScript((value) => {
      if (value !== "normal") window.localStorage.setItem("sp-font", value);
    }, scale);
    await loginAs(page, "Інспектор", DEMO.inspectorPassword);
    await expect(page.getByRole("heading", { name: "Перевірка авто" })).toBeVisible();
    await page.waitForFunction(() => Boolean(window.__smartParkingMap?.loaded()), null, {
      timeout: 60_000,
    });
    await expectComfortableLayout(page, `inspector, text size ${scale}`);

    const sizes = await page.evaluate(() => {
      const map = window.__smartParkingMap!.getContainer().getBoundingClientRect();
      return { mapWidth: map.width, mapHeight: map.height, w: innerWidth, h: innerHeight };
    });
    if (sizes.w >= 1024) {
      // a computer: the map is the larger part of the screen, whatever the text size
      expect(sizes.mapWidth).toBeGreaterThan(sizes.w * 0.55);
      expect(sizes.mapHeight).toBeGreaterThan(sizes.h * 0.7);
    } else {
      // a phone: the map is on top and clearly visible
      expect(sizes.mapHeight).toBeGreaterThan(sizes.h * 0.3);
    }
  });
}
