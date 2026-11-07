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
    await db.query("DELETE FROM payments");
    await db.query("DELETE FROM fines");
    await db.query("DELETE FROM parking_sessions");
    await db.query("DELETE FROM vehicles");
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
export async function openMap(page: Page, path = "/"): Promise<void> {
  await page.goto(path);
  await page.waitForFunction(() => Boolean(window.__smartParkingMap?.loaded()), null, {
    timeout: 60_000,
  });
}

/** Moves the map to the center of Lviv at street level, so that sites are drawn as lines. */
export async function zoomToCenter(page: Page): Promise<void> {
  await page.evaluate((center) => {
    // A phone shows a smaller area, so it is zoomed out a little to see more sites.
    const zoom = window.innerWidth < 600 ? 15.5 : 16.5;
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
 * A point of the screen over a free area of the map: not under the side panel or the bottom
 * sheet. `slot` picks one of a few different points.
 */
export async function freeMapPoint(page: Page, slot = 0): Promise<{ x: number; y: number }> {
  return page.evaluate((index) => {
    const panel = document.querySelector("aside")!.getBoundingClientRect();
    const wide = panel.width < window.innerWidth * 0.8; // side panel (desktop)
    const x = wide
      ? panel.right + (window.innerWidth - panel.right) * (0.4 + index * 0.12)
      : window.innerWidth * (0.3 + index * 0.2);
    const y = wide ? window.innerHeight * (0.35 + index * 0.1) : panel.top * (0.3 + index * 0.15);
    return { x, y };
  }, slot);
}

/**
 * Clicks on a paid site (a line of a tariff zone). The map is first moved so that the site is in
 * the free part of the screen, outside the side panel or the bottom sheet.
 */
export async function clickPaidSite(page: Page, zone?: string): Promise<void> {
  const target = await page.evaluate(async (wantedZone) => {
    const map = window.__smartParkingMap!;
    const panel = document.querySelector("aside")!.getBoundingClientRect();
    const sideBySide = panel.width < window.innerWidth * 0.8;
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
    // Keep the site out from under the panel: the padding shifts the center of the view.
    map.jumpTo({
      center: mid,
      padding: sideBySide
        ? { left: panel.width, top: 0, right: 0, bottom: 0 }
        : { left: 0, top: 0, right: 0, bottom: window.innerHeight - panel.top },
    } as never);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const box = map.getContainer().getBoundingClientRect();
    const p = map.project(mid);
    return { x: box.left + p.x, y: box.top + p.y };
  }, zone);
  if (!target) throw new Error("No paid site is visible on the map");
  await page.mouse.click(target.x, target.y);
}

/** Signs in through the /login form. */
export async function loginAs(
  page: Page,
  role: "Водій" | "Інспектор" | "Адміністратор",
  password?: string,
): Promise<void> {
  await page.getByRole("link", { name: "Увійти" }).click();
  await page.getByRole("radio", { name: new RegExp(role) }).click();
  if (password) await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: /^Увійти/ }).click();
}

export async function logout(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Вийти" }).first().click();
  await expect(page.getByRole("link", { name: "Увійти" })).toBeVisible();
}
