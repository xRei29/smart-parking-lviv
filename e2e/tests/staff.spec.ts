import { expect, request as playwrightRequest, test } from "@playwright/test";
import {
  DEMO,
  clickSiteById,
  clickPaidSite,
  loginAs,
  logout,
  makeAlwaysPaid,
  payWithCard,
  resetUserData,
  trackErrors,
  withDb,
  zoomToCenter,
} from "./helpers";

let originalWindows: unknown;
let tariffId = 0;

test.beforeAll(async () => {
  await resetUserData();
  // Remember the tariff the test is going to change, to restore it whatever happens.
  const row = await withDb((db) =>
    db.query("SELECT id, paid_windows FROM tariffs WHERE code = 'I'"),
  );
  tariffId = row.rows[0].id;
  originalWindows = row.rows[0].paid_windows;
});
test.afterAll(async () => {
  await withDb((db) =>
    db.query("UPDATE tariffs SET paid_windows = $1::jsonb WHERE id = $2", [
      JSON.stringify(originalWindows),
      tariffId,
    ]),
  );
  await withDb((db) => db.query("DELETE FROM holidays WHERE name LIKE '%(тест)%'"));
  await resetUserData();
});

test("admin changes a tariff, inspector fines an unpaid car, the driver pays with a discount", async ({
  page,
}) => {
  const errors = trackErrors(page);

  // --- admin: the tariff of zone I is paid all day (so that the test works at any hour) --------
  await loginAs(page, "Адміністратор", DEMO.adminPassword);
  await expect(page).toHaveURL(/\/admin$/);
  await page.getByRole("tab", { name: "Тарифи" }).click();
  const editor = page.getByRole("region", { name: "Тариф I", exact: true });
  await expect(editor).toBeVisible();
  await editor.getByLabel("З", { exact: true }).first().fill("00:00");
  await editor.getByLabel("До", { exact: true }).first().fill("23:59");
  await editor.getByRole("button", { name: "Зберегти" }).click();
  await expect(editor.getByText("Збережено")).toBeVisible();
  const saved = await withDb((db) =>
    db.query("SELECT paid_windows FROM tariffs WHERE id = $1", [tariffId]),
  );
  expect(saved.rows[0].paid_windows).toEqual([
    { days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "23:59" },
  ]);

  // a wrong value is explained on the screen and not sent
  await editor.getByLabel("Ставка, грн/год").fill("-5");
  await editor.getByRole("button", { name: "Зберегти" }).click();
  await expect(editor.getByRole("alert")).toContainText("Ставка: число від 0 до 1000");
  await editor.getByLabel("Ставка, грн/год").fill("45");

  // holidays: add, see, remove
  await page.getByRole("tab", { name: "Свята" }).click();
  await page.getByLabel("Дата", { exact: true }).fill("2026-12-25");
  await page.getByLabel("Назва", { exact: true }).fill("Різдво (тест)");
  await page.getByRole("button", { name: "Додати свято" }).click();
  await expect(page.getByText("Різдво (тест)")).toBeVisible();
  await page.getByRole("button", { name: /Видалити свято Різдво/ }).click();
  await expect(page.getByText("Різдво (тест)")).toHaveCount(0);

  await page.getByRole("tab", { name: "Статистика" }).click();
  await expect(page.getByText("Запитів планувальника за 24 год")).toBeVisible();
  await logout(page);

  // --- inspector: pick the site on the map, check the plate, write a fine ----------------------
  await loginAs(page, "Інспектор", DEMO.inspectorPassword);
  await expect(page).toHaveURL(/\/inspector$/);
  await page.waitForFunction(() => Boolean(window.__smartParkingMap?.loaded()), null, {
    timeout: 60_000,
  });
  await zoomToCenter(page);
  await clickPaidSite(page, "I");
  await expect(page.getByText(/Перевіряємо майданчик/)).toBeVisible();

  await page.getByLabel("Номерний знак").fill("ка 5555 вм");
  await page.getByRole("button", { name: "Перевірити" }).click();
  const verdict = page.getByRole("status").filter({ hasText: "Не сплачено" });
  await expect(verdict).toBeVisible();
  await expect(verdict).toContainText("KA5555BM");

  await page.getByRole("button", { name: "Виписати постанову" }).click();
  await page.getByRole("button", { name: /Підтвердити/ }).click();
  await expect(page.getByText(/виписано: 400/)).toBeVisible();
  await page.getByRole("button", { name: "Перевірити" }).click();
  await expect(page.getByText("Несплачених штрафів: 1")).toBeVisible();
  await logout(page);

  // --- driver: registers the car that was fined and pays half of the fine ----------------------
  await loginAs(page, "Водій");
  await page.getByRole("navigation").getByRole("link", { name: "Гараж" }).click();
  await page.getByLabel("Номерний знак").fill("KA5555BM");
  await page.getByRole("button", { name: "Додати авто" }).click();
  await expect(page.getByText("Активне")).toBeVisible();

  await page.getByRole("navigation").getByRole("link", { name: "Штрафи" }).click();
  await expect(page.getByText("200 грн", { exact: true })).toBeVisible();
  await expect(page.getByText(/Знижка 50% діє до/)).toBeVisible();
  // the ladder: one fine so far, the next one costs the same
  await expect(page.getByText("Наступне порушення: 400 грн")).toBeVisible();
  await page.getByRole("button", { name: /Сплатити 200/ }).click();
  await payWithCard(page, "4242 4242 4242 4242", "200");
  await expect(page.getByRole("dialog").getByRole("status")).toContainText("Оплата успішна");
  await page.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByText("Не сплачено")).toHaveCount(0);

  const fine = await withDb((db) => db.query("SELECT status FROM fines"));
  expect(fine.rows).toEqual([{ status: "PAID" }]);
  expect(errors).toEqual([]);
});

test("roles are separated in the interface and on the server", async ({ page }) => {
  await page.goto("/admin");
  // no sign-in: the sign-in page, which brings the user back afterwards
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin$/);

  // a driver is not let into the administrator's pages: they land on their own, and the
  // server refuses the data as well
  await page.getByRole("button", { name: "Увійти як демо-водій" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/app$/);

  const forbidden = await page.request.get("/api/admin/tariffs");
  expect(forbidden.status()).toBe(403);
  const inspector = await page.request.get("/api/inspector/check?plate=AA0001BB");
  expect(inspector.status()).toBe(403);

  await logout(page);
  const anonymous = await page.request.get("/api/admin/tariffs");
  expect(anonymous.status()).toBe(401);

  // a wrong password is refused with a readable message
  await page.goto("/login");
  const demo = page.getByRole("region", { name: "Демо-доступ" });
  await demo.getByRole("radio", { name: /Адміністратор/ }).click();
  await demo.getByLabel("Пароль").fill("wrong-password");
  await demo.getByRole("button", { name: /^Увійти/ }).click();
  await expect(page.getByRole("alert")).toContainText("Невірна пошта або пароль");
});

test("the inspector sees the cars past their paid time at a site, checks one and fines it", async ({
  page,
  baseURL,
}) => {
  // the verdict depends on the hour (at night parking is free): make every tariff paid all day
  const restoreTariffs = await makeAlwaysPaid();
  test.setTimeout(120_000);
  try {
    // A driver with a car whose paid time ended 20 minutes ago, at a paid street site. Less than
    // 30 minutes on purpose: when the demo driver's sessions are listed (the app on a phone does it
    // every 30 s), the server closes sessions that ended more than 30 minutes ago
    // (EXPIRED_CLOSE_AFTER_MS), and the inspector would then see an empty list.
    const driver = await playwrightRequest.newContext({ baseURL });
    await driver.post("/api/auth/demo-login", { data: { role: "driver" } });
    await driver.post("/api/vehicles", { data: { plate: "KA9999BM" } });
    await driver.dispose();
    const site = (
      await withDb((db) =>
        db.query(
          `SELECT id::int AS id, ST_X(centroid)::float AS lng, ST_Y(centroid)::float AS lat
         FROM parking_sites
         WHERE tariff_zone_id IS NOT NULL AND GeometryType(geom) IN ('LINESTRING', 'MULTILINESTRING') ORDER BY id LIMIT 1`,
        ),
      )
    ).rows[0];
    await withDb((db) =>
      db.query(
        `INSERT INTO parking_sessions (user_id, vehicle_id, site_id, started_at, status, paid_until, fee_uah)
       SELECT uv.user_id, uv.vehicle_id, $1, now() - interval '2 hours', 'ACTIVE',
              now() - interval '20 minutes', 40
       FROM user_vehicles uv`,
        [site.id],
      ),
    );

    await loginAs(page, "Інспектор", DEMO.inspectorPassword);
    await expect(page).toHaveURL(/\/inspector$/);
    await page.waitForFunction(() => Boolean(window.__smartParkingMap?.loaded()), null, {
      timeout: 60_000,
    });
    await expect(page.getByText("Майданчик не вибрано")).toBeVisible();

    // choosing the site shows who is past their paid time there
    await clickSiteById(page, site.id, site.lng, site.lat);
    const list = page.getByRole("region", { name: /Прострочені авто/ });
    await expect(list).toContainText("KA9999BM");
    await expect(list).toContainText("прострочено на 20 хв");

    // one tap checks the car: it is not paid, and a fine can be written
    await list.getByRole("button", { name: "Перевірити авто KA9999BM" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Не сплачено" })).toBeVisible();
    await page.getByRole("button", { name: "Виписати постанову" }).click();
    await page.getByRole("button", { name: /Підтвердити/ }).click();
    await expect(page.getByText(/виписано: 400/)).toBeVisible();

    // the list remembers that this car was fined
    await expect(list).toContainText("постанову виписано");
  } finally {
    await restoreTariffs();
  }
});
