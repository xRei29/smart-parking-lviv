import { expect, type Page } from "@playwright/test";
import pg from "pg";

export const DEMO = {
  inspectorPassword: process.env["DEMO_INSPECTOR_PASSWORD"] ?? "demo-inspector-123",
  adminPassword: process.env["DEMO_ADMIN_PASSWORD"] ?? "demo-admin-123",
};

/** Rynok square, the center of the map. */
const CENTER = { lng: 24.0315, lat: 49.8419 };

/** A short-lived database connection for test set-up and checks. */
export async function withDb<T>(body: (db: pg.Client) => Promise<T>): Promise<T> {
  const url = process.env["DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is not set (copy .env.example to .env)");
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    return await body(db);
  } finally {
    await db.end();
  }
}

/** Removes what the tests create (drivers' vehicles, sessions, payments, fines). */
export async function resetUserData(): Promise<void> {
  await withDb(async (db) => {
    await db.query("DELETE FROM notifications");
    await db.query("DELETE FROM parking_orders");
    await db.query("DELETE FROM payments");
    await db.query("DELETE FROM fines");
    await db.query("DELETE FROM parking_sessions");
    await db.query("DELETE FROM vehicles");
    await db.query("DELETE FROM saved_cards");
    await db.query("UPDATE users SET autopay = false");
    await db.query("UPDATE users SET totp_enabled = false, totp_secret_enc = NULL");
    await db.query("DELETE FROM recovery_codes");
    await db.query("DELETE FROM audit_log");
  });
}

/** Collects JavaScript errors of the page: a test fails if the app throws. */
export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

interface MapHandle {
  jumpTo(options: { center: [number, number]; zoom: number }): void;
  loaded(): boolean;
  project(lngLat: [number, number]): { x: number; y: number };
  getContainer(): HTMLElement;
  getStyle(): { layers: { type: string; paint?: Record<string, unknown> }[] };
  queryRenderedFeatures(options: { layers: string[] }): {
    properties: Record<string, unknown>;
    geometry: { type: string; coordinates: unknown };
  }[];
}
declare global {
  interface Window {
    __smartParkingMap?: MapHandle;
  }
}

/** Opens the app and waits until the map and the sites are loaded. */
export async function openMap(page: Page, path = "/map"): Promise<void> {
  await page.goto(path);
  await page.waitForFunction(() => Boolean(window.__smartParkingMap?.loaded()), null, {
    timeout: 60_000,
  });
}

/** Moves the map to the center of Lviv at street level, so that sites are drawn as lines. */
export async function zoomToCenter(page: Page): Promise<void> {
  await page.evaluate((center) => {
    // A small map (a phone, or the inspector's map beside the form) shows a smaller area, so it
    // is zoomed out a little to see more sites.
    const box = window.__smartParkingMap!.getContainer();
    const zoom = box.clientHeight < 400 ? 15 : box.clientWidth < 1000 ? 15.5 : 16.5;
    window.__smartParkingMap!.jumpTo({ center: [center.lng, center.lat], zoom });
  }, CENTER);
  await expect
    .poll(
      () =>
        page.evaluate(
          () => window.__smartParkingMap!.queryRenderedFeatures({ layers: ["sites-lines"] }).length,
        ),
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0);
}

/**
 * A point of the screen over a free area of the map: not under the search bar, the route panel,
 * the site card or the map buttons. `slot` picks one of a few different points.
 */
export async function freeMapPoint(page: Page, slot = 0): Promise<{ x: number; y: number }> {
  // while a point is being picked the route panel is folded away; wait for that
  await expect(page.getByTestId("route-panel")).toHaveCount(0);
  return page.evaluate((index) => {
    const box = window.__smartParkingMap!.getContainer().getBoundingClientRect();
    const covered = [
      ...document.querySelectorAll(
        '[data-testid="map-search"], [data-testid="route-panel"], [data-testid="site-card"], .maplibregl-ctrl',
      ),
    ].map((element) => element.getBoundingClientRect());
    const free: { x: number; y: number }[] = [];
    for (const fx of [0.5, 0.6, 0.7, 0.8, 0.4, 0.3]) {
      for (const fy of [0.45, 0.55, 0.65, 0.35]) {
        const x = box.left + box.width * fx;
        const y = box.top + box.height * fy;
        const hit = covered.some(
          (r) => x > r.left - 12 && x < r.right + 12 && y > r.top - 12 && y < r.bottom + 12,
        );
        if (!hit) free.push({ x, y });
      }
    }
    return free[index * 3] ?? free[index] ?? free[0]!;
  }, slot);
}

/**
 * Clicks on a given site (the map is first moved to it). The site must be a line or an area:
 * the click lands on a point of its drawing.
 */
export async function clickSiteById(page: Page, siteId: number, lng: number, lat: number) {
  const target = await page.evaluate(
    async ({ id, center }) => {
      const map = window.__smartParkingMap!;
      map.jumpTo({ center: center as [number, number], zoom: 17 });
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const feature = map
        .queryRenderedFeatures({ layers: ["sites-lines"] })
        .find((f) => f.properties["id"] === id && f.geometry.type === "LineString");
      if (!feature) return null;
      const coords = feature.geometry.coordinates as [number, number][];
      const mid = coords[Math.floor(coords.length / 2)]!;
      const box = map.getContainer().getBoundingClientRect();
      const p = map.project(mid);
      return { x: box.left + p.x, y: box.top + p.y };
    },
    { id: siteId, center: [lng, lat] },
  );
  if (!target) throw new Error(`Site ${siteId} is not drawn as a line on the map`);
  await page.mouse.click(target.x, target.y);
}

/**
 * Clicks on a paid site (a line of a tariff zone). The map is first moved so that the site is in
 * the free part of the screen, outside the side panel or the bottom sheet.
 */
export async function clickPaidSite(page: Page, zone?: string): Promise<void> {
  const target = await page.evaluate(async (wantedZone) => {
    const map = window.__smartParkingMap!;
    // Keep the site away from the search bar and from the route panel, if it is open.
    const panel = document.querySelector('[data-testid="route-panel"]')?.getBoundingClientRect();
    const mapBox = map.getContainer().getBoundingClientRect();
    const sideBySide = panel !== undefined && panel.width < window.innerWidth * 0.8;
    const all = map.queryRenderedFeatures({ layers: ["sites-lines"] });
    const screenPoints = (f: (typeof all)[number]) =>
      (f.geometry.coordinates as [number, number][]).map((c) => map.project(c));
    // A click selects whatever is under the cursor, so take a site that has no neighbour close to
    // it: otherwise another site (for example a tourist-bus zone) could be selected instead.
    const clearance = (candidate: (typeof all)[number]): number => {
      const mine = candidate.properties["id"];
      const own = screenPoints(candidate);
      const middle = own[Math.floor(own.length / 2)]!;
      let nearest = Infinity;
      for (const other of all) {
        if (other.properties["id"] === mine || other.geometry.type !== "LineString") continue;
        for (const p of screenPoints(other))
          nearest = Math.min(nearest, Math.hypot(p.x - middle.x, p.y - middle.y));
      }
      return nearest;
    };
    const feature = all
      .filter(
        (f) =>
          f.properties["zone"] &&
          f.properties["zone"] !== "null" &&
          (!wantedZone || f.properties["zone"] === wantedZone) &&
          f.geometry.type === "LineString",
      )
      .map((f) => ({ f, c: clearance(f) }))
      .sort((x, y) => y.c - x.c)[0]?.f;
    if (!feature) return null;
    const coords = feature.geometry.coordinates as [number, number][];
    const mid = coords[Math.floor(coords.length / 2)]!;
    map.jumpTo({
      center: mid,
      padding: { left: sideBySide ? panel.right - mapBox.left : 0, top: 90, right: 0, bottom: 0 },
    } as never);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const box = map.getContainer().getBoundingClientRect();
    const p = map.project(mid);
    return { x: box.left + p.x, y: box.top + p.y };
  }, zone);
  if (!target) throw new Error("No paid site is visible on the map");
  await page.mouse.click(target.x, target.y);
}

/** Opens the route planner panel (it is closed until the "Маршрут" button is pressed). */
export async function openRoutePanel(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Маршрут" }).click();
  await expect(page.getByTestId("route-panel")).toBeVisible();
}

/**
 * Makes every tariff paid around the clock, so that a test can buy parking time at any hour
 * (the price is computed by the server from the tariff). Returns a function that puts the
 * original paid windows back.
 */
export async function makeAlwaysPaid(): Promise<() => Promise<void>> {
  const saved = await withDb((db) => db.query("SELECT id, paid_windows FROM tariffs"));
  const allDay = JSON.stringify([{ days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "23:59" }]);
  await withDb((db) => db.query("UPDATE tariffs SET paid_windows = $1::jsonb", [allDay]));
  return async () => {
    for (const row of saved.rows) {
      await withDb((db) =>
        db.query("UPDATE tariffs SET paid_windows = $1::jsonb WHERE id = $2", [
          JSON.stringify(row.paid_windows),
          row.id,
        ]),
      );
    }
  };
}

/** The amount on a button such as "Сплатити 90 грн і почати": the number, as text ("90"). */
export async function amountOn(button: import("@playwright/test").Locator): Promise<string> {
  const text = (await button.textContent()) ?? "";
  const match = /(\d+(?:,\d)?)\s*грн/.exec(text);
  if (!match) throw new Error(`No amount in "${text}"`);
  return match[1]!;
}

/** Fills the card form of the payment window and presses "Сплатити". */
export async function payWithCard(page: Page, number: string, amount = ""): Promise<void> {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Номер картки").fill(number);
  await dialog.getByLabel("Термін дії").fill("1230");
  await dialog.getByLabel("CVV").fill("123");
  await dialog.getByRole("button", { name: new RegExp(`Сплатити ${amount}`) }).click();
}

/** Signs in through the /login form. */
export async function loginAs(
  page: Page,
  role: "Водій" | "Інспектор" | "Адміністратор",
  password?: string,
): Promise<void> {
  await page.goto("/login");
  // the demo section of the page (the e-mail form has its own "Увійти" button)
  const demo = page.getByRole("region", { name: "Демо-доступ" });
  await demo.getByRole("radio", { name: new RegExp(role) }).click();
  if (password) await demo.getByLabel("Пароль").fill(password);
  await demo.getByRole("button", { name: /^Увійти/ }).click();
}

export async function logout(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Меню користувача" }).click();
  // the sign-out request must be finished before anything else is checked
  const done = page.waitForResponse((r) => r.url().includes("/api/auth/logout"));
  await page.getByRole("menuitem", { name: "Вийти" }).click();
  await done;
  await expect(page).toHaveURL(/\/$/); // back to the start page
}
