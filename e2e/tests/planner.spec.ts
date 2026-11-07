import { expect, test } from "@playwright/test";
import { freeMapPoint, openMap, trackErrors, zoomToCenter } from "./helpers";

test.describe("planner", () => {
  test("two stops picked on the map give parking options with routes", async ({ page }) => {
    const errors = trackErrors(page);
    await openMap(page);
    await zoomToCenter(page);

    // Add two stops by clicking on the map ("Додати з карти")
    for (const slot of [0, 1]) {
      await page.getByRole("button", { name: "Додати з карти" }).click();
      const point = await freeMapPoint(page, slot);
      await page.mouse.click(point.x, point.y);
      await expect(page.getByRole("listitem").filter({ hasText: "Точка на карті" })).toHaveCount(
        slot + 1,
      );
    }

    // Weekday morning, "in a hurry"
    await page.getByLabel("Час прибуття").fill("2026-11-09T11:00");
    await page.getByRole("button", { name: "Поспішаю", exact: true }).click();
    await page.getByRole("button", { name: "Знайти парковку" }).click();

    await expect(page.getByRole("heading", { name: "Варіанти паркування" })).toBeVisible();
    // At least the "balanced" card; its explanation is shown, and a parking marker is on the map
    await expect(page.getByRole("button", { name: /Збалансований/ })).toBeVisible();
    await expect(page.getByText(/пішки/).first()).toBeVisible();
    await expect(page.getByRole("img", { name: /^Парковка 1:/ })).toBeVisible();
    await expect(page.getByRole("img", { name: /^Зупинка 1:/ })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("changing the stops drops the old answer", async ({ page }) => {
    await openMap(page);
    await zoomToCenter(page);
    await page.getByRole("button", { name: "Додати з карти" }).click();
    const point = await freeMapPoint(page);
    await page.mouse.click(point.x, point.y);
    await page.getByRole("button", { name: "Знайти парковку" }).click();
    await expect(page.getByRole("heading", { name: "Варіанти паркування" })).toBeVisible();

    await page.getByRole("button", { name: /^Прибрати зупинку/ }).click();
    await expect(page.getByRole("heading", { name: "Варіанти паркування" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Знайти парковку" })).toBeDisabled();
  });
});

test.describe("planner error states", () => {
  const body = {
    stops: [],
  };
  void body;

  async function planWithOneStop(page: import("@playwright/test").Page) {
    await openMap(page);
    await zoomToCenter(page);
    await page.getByRole("button", { name: "Додати з карти" }).click();
    const point = await freeMapPoint(page);
    await page.mouse.click(point.x, point.y);
  }

  test("a server error shows a message and a retry that works", async ({ page }) => {
    await planWithOneStop(page);
    let fail = true;
    await page.route("**/api/plans", async (route) => {
      if (fail)
        await route.fulfill({
          status: 500,
          json: { code: "internal_error", message: "x", details: null },
        });
      else await route.continue();
    });

    await page.getByRole("button", { name: "Знайти парковку" }).click();
    await expect(page.getByRole("alert")).toContainText("Не вдалося порахувати варіанти");

    fail = false;
    await page.getByRole("button", { name: "Спробувати ще раз" }).click();
    await expect(page.getByRole("heading", { name: "Варіанти паркування" })).toBeVisible();
  });

  test("too many requests and a lost connection have their own messages", async ({ page }) => {
    await planWithOneStop(page);
    await page.route("**/api/plans", (route) =>
      route.fulfill({ status: 429, json: { code: "bad_request", message: "x", details: null } }),
    );
    await page.getByRole("button", { name: "Знайти парковку" }).click();
    await expect(page.getByRole("alert")).toContainText("Забагато запитів");

    await page.unroute("**/api/plans");
    await page.route("**/api/plans", (route) => route.abort("failed"));
    await page.getByRole("button", { name: "Спробувати ще раз" }).click();
    await expect(page.getByRole("alert")).toContainText("Немає зв'язку із сервером");
  });

  test("an empty answer explains why there is no parking", async ({ page }) => {
    await planWithOneStop(page);
    await page.route("**/api/plans", (route) =>
      route.fulfill({
        json: {
          plans: [],
          meta: { candidates: 5, computedMs: 10, degraded: false, reason: "no_feasible_parking" },
        },
      }),
    );
    await page.getByRole("button", { name: "Знайти парковку" }).click();
    await expect(page.getByText("Не знайшли місць у межах пішої доступності")).toBeVisible();
  });

  test("a degraded answer warns that the estimate is approximate", async ({ page }) => {
    await planWithOneStop(page);
    await page.route("**/api/plans", async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      await route.fulfill({ response, json: { ...json, meta: { ...json.meta, degraded: true } } });
    });
    await page.getByRole("button", { name: "Знайти парковку" }).click();
    await expect(page.getByText(/Результат наближений/)).toBeVisible();
  });
});
