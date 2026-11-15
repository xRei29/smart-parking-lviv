import { expect, test, type Page } from "@playwright/test";
import { openMap, trackErrors } from "./helpers";

// Light / dark / system theme (the default follows the device; a hand-made choice is remembered).

const theme = (page: Page) =>
  page.evaluate(() => ({
    resolved: document.documentElement.getAttribute("data-theme"),
    mode: document.documentElement.getAttribute("data-theme-mode"),
    stored: window.localStorage.getItem("sp-theme"),
    bar: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
  }));

/** The background color of the base map that is on the screen now. */
const baseMapColor = (page: Page) =>
  page.evaluate(() => {
    const layers = window.__smartParkingMap!.getStyle().layers;
    const background = layers.find((layer) => layer.type === "background");
    return String((background?.paint as Record<string, unknown>)["background-color"]).toLowerCase();
  });

test.describe("theme", () => {
  test('"system" follows the device, also while the page is open', async ({ page }) => {
    const errors = trackErrors(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await openMap(page);
    expect(await theme(page)).toMatchObject({ resolved: "dark", mode: "system", stored: null });

    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(async () => (await theme(page)).resolved).toBe("light");
    expect((await theme(page)).bar).toBe("#f5f1ea"); // the browser bar follows too
    expect(errors).toEqual([]);
  });

  test("a hand-made choice wins over the device and survives a reload", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openMap(page);
    await page.getByRole("radio", { name: "Темна тема" }).click();
    await expect.poll(async () => (await theme(page)).resolved).toBe("dark");
    expect(await theme(page)).toMatchObject({ mode: "dark", stored: "dark", bar: "#0d0e11" });

    await page.reload();
    await page.waitForFunction(() => Boolean(window.__smartParkingMap?.loaded()));
    expect(await theme(page)).toMatchObject({ resolved: "dark", mode: "dark" });
    await expect(page.getByRole("radio", { name: "Темна тема" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    // back to "system": nothing is stored any more, the device decides again
    await page.getByRole("radio", { name: "Як у системі" }).click();
    await expect.poll(async () => (await theme(page)).resolved).toBe("light");
    expect((await theme(page)).stored).toBeNull();
  });

  test("the base map changes with the theme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openMap(page);
    expect(await baseMapColor(page)).toBe("#f8f4f0");

    await page.getByRole("radio", { name: "Темна тема" }).click();
    await expect.poll(() => baseMapColor(page), { timeout: 20_000 }).toBe("#45516e");

    await page.getByRole("radio", { name: "Світла тема" }).click();
    await expect.poll(() => baseMapColor(page), { timeout: 20_000 }).toBe("#f8f4f0");
  });

  test("the right theme is on the page before the app has started (no white flash)", async ({
    page,
  }) => {
    await page.addInitScript(() => window.localStorage.setItem("sp-theme", "dark"));
    // hold the app back, so that what the browser shows before it starts can be looked at
    await page.route("**/src/main.tsx*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await page.goto("/", { waitUntil: "commit" });
    await page.waitForFunction(() => document.getElementById("root") !== null);

    const before = await page.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-theme"),
      appStarted: (document.getElementById("root")?.childElementCount ?? 0) > 0,
    }));
    expect(before.appStarted).toBe(false);
    expect(before.theme).toBe("dark");
  });

  test("blocked storage does not break the page", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new Error("storage is blocked");
        },
      });
    });
    await page.emulateMedia({ colorScheme: "dark" });
    const errors = trackErrors(page);
    await page.goto("/");
    await page.waitForFunction(() => document.getElementById("root")!.childElementCount > 0);
    expect(await page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe(
      "dark",
    );
    // choosing still works for this visit
    await page.getByRole("radio", { name: "Світла тема" }).click();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
      .toBe("light");
    expect(errors).toEqual([]);
  });
});
