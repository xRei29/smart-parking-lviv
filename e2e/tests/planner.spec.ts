import { expect, test } from "@playwright/test";
import { freeMapPoint, openMap, openRoutePanel, trackErrors, zoomToCenter } from "./helpers";

test.describe("planner", () => {
  test("two stops picked on the map give parking options with routes", async ({ page }) => {
    const errors = trackErrors(page);
    await openMap(page);
    await zoomToCenter(page);
    await openRoutePanel(page);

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

  test("with the English interface the explanation of a route is in English too", async ({
    page,
  }) => {
    await page.addInitScript(() => window.localStorage.setItem("sp-lang", "en"));
    await openMap(page);
    await zoomToCenter(page);
    await page.getByRole("button", { name: "Route" }).click();
    await expect(page.getByTestId("route-panel")).toBeVisible();

    await page.getByRole("button", { name: "Add from map" }).click();
    const point = await freeMapPoint(page, 0);
    await page.mouse.click(point.x, point.y);
    await page.getByLabel("Arrival time").fill("2026-11-09T11:00");
    await page.getByRole("button", { name: "In a hurry", exact: true }).click();
    await page.getByRole("button", { name: "Find parking" }).click();

    const reasons = page.locator("ul.list-disc li");
    await expect(reasons.first()).toBeVisible();
    await expect(reasons.first()).toContainText("on foot");
    // street names are data, but no sentence of the explanation is left in Ukrainian
    for (const text of await reasons.allTextContents()) {
      expect(text).not.toMatch(/[А-Яа-яІіЇїЄє]/);
    }
  });

  test("changing the stops drops the old answer", async ({ page }) => {
    await openMap(page);
    await zoomToCenter(page);
    await openRoutePanel(page);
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
    await openRoutePanel(page);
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

test.describe("one parking first", () => {
  test("the walking limit slider is sent with the request, 15 minutes by default", async ({
    page,
  }) => {
    await openMap(page);
    await zoomToCenter(page);
    await openRoutePanel(page);
    await page.getByRole("button", { name: "Додати з карти" }).click();
    const point = await freeMapPoint(page);
    await page.mouse.click(point.x, point.y);

    const slider = page.getByLabel(/Готовий йти пішки/);
    await expect(slider).toHaveValue("15");

    const first = page.waitForRequest("**/api/plans");
    await page.getByRole("button", { name: "Знайти парковку" }).click();
    expect((await first).postDataJSON().preferences.maxWalkMin).toBe(15);
    await expect(page.getByRole("heading", { name: "Варіанти паркування" })).toBeVisible();
    await expect(page.getByText(/Ліміт пішки: 15 хв/)).toBeVisible();

    await slider.fill("8");
    await expect(page.getByText("Готовий йти пішки: до 8 хв")).toBeVisible();
    const second = page.waitForRequest("**/api/plans");
    await page.getByRole("button", { name: "Знайти парковку" }).click();
    expect((await second).postDataJSON().preferences.maxWalkMin).toBe(8);
  });

  // The real planner, the real database: close stops share one parking, distant ones do not.
  const A = { label: "A", lat: 49.8419, lng: 24.0315, dwellMin: 60 };
  const plan = async (request: import("@playwright/test").APIRequestContext, stops: object[]) => {
    const res = await request.post("/api/plans", {
      data: { stops, arrivalAt: "2026-11-09T11:00:00+02:00" },
    });
    expect(res.status()).toBe(200);
    const json = await res.json();
    return json.plans.find((p: { label: string }) => p.label === "balanced");
  };

  test("two stops about 600 m apart get one parking", async ({ request }) => {
    const balanced = await plan(request, [A, { ...A, label: "B", lng: A.lng + 0.0084 }]);
    expect(balanced.groups).toHaveLength(1);
    expect(balanced.groups[0].stopIdx).toEqual([0, 1]);
  });

  test("two stops about 2.4 km apart get two parkings, and the answer says why", async ({
    request,
  }) => {
    const balanced = await plan(request, [A, { ...A, label: "B", lng: A.lng + 0.0334 }]);
    expect(balanced.groups).toHaveLength(2);
    expect(balanced.groups[1].why[0].code).toMatch(/^split_/);
  });
});
