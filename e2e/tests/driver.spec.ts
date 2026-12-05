import { expect, request as playwrightRequest, test } from "@playwright/test";
import {
  amountOn,
  clickPaidSite,
  DEMO,
  logout,
  makeAlwaysPaid,
  payWithCard,
  resetUserData,
  trackErrors,
  withDb,
  zoomToCenter,
} from "./helpers";

// Prepaid parking: the driver chooses how long, pays, and only then the parking is active.

let restoreTariffs: () => Promise<void>;
test.beforeAll(async () => {
  // the price is computed by the server from the tariff: make it the same at any hour
  restoreTariffs = await makeAlwaysPaid();
});
test.afterAll(async () => {
  await restoreTariffs();
  await resetUserData();
});
test.beforeEach(async () => {
  await resetUserData();
});

test("driver: garage, choosing the time, paying, extending and ending the parking", async ({
  page,
  baseURL,
}) => {
  const errors = trackErrors(page);
  await page.goto("/app/vehicles"); // not signed in: the sign-in page, then back here

  // --- garage -----------------------------------------------------------------------------
  await page.getByRole("button", { name: "Увійти як демо-водій" }).click();
  await page.getByLabel("Номерний знак").fill("ка 7777 вм");
  await page.getByRole("button", { name: "Додати авто" }).click();
  await expect(page.getByText("KA7777BM")).toBeVisible();
  await expect(page.getByText("Активне")).toBeVisible();

  // the same plate again, in Latin letters, is refused with a readable message
  await page.getByLabel("Номерний знак").fill("KA7777BM");
  await page.getByRole("button", { name: "Додати авто" }).click();
  await expect(page.getByRole("alert")).toContainText("вже є у вашому гаражі");
  await page.getByLabel("Номерний знак").fill("!!");
  await page.getByRole("button", { name: "Додати авто" }).click();
  await expect(page.getByRole("alert")).toContainText("Некоректний номер");

  // --- choosing the time at a paid site picked on the map ----------------------------------
  await page.getByRole("link", { name: "Карта", exact: true }).click();
  await page.waitForFunction(() => Boolean(window.__smartParkingMap?.loaded()));
  await zoomToCenter(page);
  await clickPaidSite(page);
  const card = page.getByTestId("site-card");
  await expect(card.getByText("Скільки часу потрібно?")).toBeVisible();

  // the price follows the time; nothing is bought yet
  const buy = card.getByRole("button", { name: /Сплатити .* і почати/ });
  const oneHour = await amountOn(buy); // the default is one hour
  await card.getByRole("button", { name: "2 год", exact: true }).click();
  await expect(card.getByRole("button", { name: "2 год", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => amountOn(buy)).not.toBe(oneHour);
  await card.getByRole("button", { name: "Менше часу" }).click(); // 2 h -> 1 h 30 min
  await expect(card.getByText("1 год 30 хв")).toBeVisible();
  await card.getByRole("button", { name: "Більше часу" }).click(); // back to 2 h
  await expect(card.getByRole("button", { name: "2 год", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const twoHours = await amountOn(buy);
  expect((await withDb((db) => db.query("SELECT 1 FROM parking_sessions"))).rowCount).toBe(0);

  // --- the payment window ----------------------------------------------------------------------
  await buy.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(`${twoHours} грн`);

  // a card with a mistyped number is stopped on the screen, before any request
  await dialog.getByLabel("Номер картки").fill("4242 4242 4242 4243");
  await dialog.getByLabel("Термін дії").fill("1230");
  await dialog.getByLabel("CVV").fill("123");
  await dialog.getByRole("button", { name: /Сплатити/ }).click();
  await expect(dialog.getByText("Перевірте номер картки")).toBeVisible();

  // the bank declines the card: a clear message, and still no parking
  await payWithCard(page, "4000 0000 0000 0002");
  await expect(dialog.getByText("Оплата не пройшла")).toBeVisible();
  await expect(dialog.getByText("Банк відхилив картку")).toBeVisible();
  expect((await withDb((db) => db.query("SELECT 1 FROM parking_sessions"))).rowCount).toBe(0);
  await dialog.getByRole("button", { name: "Спробувати іншою карткою" }).click();

  // a card with 3-D Secure: the bank asks for a code
  await payWithCard(page, "4000 0000 0000 3220");
  await dialog.getByLabel("Код із SMS").fill("000000");
  await dialog.getByRole("button", { name: "Підтвердити" }).click();
  await expect(dialog.getByText("Невірний код")).toBeVisible();
  await dialog.getByLabel("Код із SMS").fill("123456");
  await dialog.getByRole("button", { name: "Підтвердити" }).click();

  // success: the person sees the result and the receipt
  await expect(dialog.getByRole("status")).toContainText("Оплата успішна");
  await expect(dialog).toContainText(`${twoHours} грн`);
  await expect(dialog).toContainText("•••• 3220");
  await expect(dialog).toContainText(/SP-\d{4}-\d{6}/);
  await dialog.getByRole("button", { name: "Готово" }).click();

  // --- the parking is active, with a countdown --------------------------------------------------
  await expect(page).toHaveURL(/\/app\/session$/);
  await expect(page.getByLabel("Залишилось часу")).toHaveText(/^01:5\d:\d\d$/);
  await expect(page.getByText(/Оплачено до \d\d:\d\d/)).toBeVisible();

  const session = await withDb((db) =>
    db.query(
      `SELECT status, site_id, fee_uah::float AS fee,
              (extract(epoch FROM paid_until - started_at) / 60)::float AS minutes
       FROM parking_sessions`,
    ),
  );
  expect(session.rows).toHaveLength(1);
  expect(session.rows[0]).toMatchObject({ status: "ACTIVE", minutes: 120 });

  // --- the inspector sees the car as paid, and as unpaid when the paid time is over ------------
  const staff = await playwrightRequest.newContext({ baseURL });
  const login = await staff.post("/api/auth/demo-login", {
    data: { role: "inspector", password: DEMO.inspectorPassword },
  });
  expect(login.status()).toBe(200);
  const check = async () =>
    (
      await (
        await staff.get(`/api/inspector/check?plate=KA7777BM&siteId=${session.rows[0].site_id}`)
      ).json()
    ).verdict;
  expect(await check()).toBe("PAID");

  // --- extending: more time is bought and paid the same way -------------------------------------
  const extend = page.getByRole("button", { name: /Подовжити й сплатити/ });
  await page.getByRole("button", { name: "1 год", exact: true }).click();
  await expect.poll(() => amountOn(extend)).toMatch(/\d/);
  await extend.click();
  await payWithCard(page, "4242 4242 4242 4242");
  await expect(dialog.getByRole("status")).toContainText("Оплата успішна");
  await dialog.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByLabel("Залишилось часу")).toHaveText(/^02:5\d:\d\d$/);
  const extended = await withDb((db) =>
    db.query(
      "SELECT (extract(epoch FROM paid_until - started_at) / 60)::float AS minutes FROM parking_sessions",
    ),
  );
  expect(extended.rows).toHaveLength(1); // still one session
  expect(extended.rows[0].minutes).toBe(180); // 2 h + 1 h

  // when the paid time is over, the car is no longer covered (the inspector may fine it) ...
  await withDb((db) =>
    db.query("UPDATE parking_sessions SET paid_until = now() - interval '1 minute'"),
  );
  expect(await check()).toBe("NOT_PAID");
  await page.reload();
  await expect(page.getByText("Час минув").first()).toBeVisible();

  // ... and a payment for more time puts it right
  await page.getByRole("button", { name: /Подовжити й сплатити/ }).click();
  await payWithCard(page, "4242 4242 4242 4242");
  await expect(dialog.getByRole("status")).toContainText("Оплата успішна");
  await dialog.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByLabel("Залишилось часу")).toHaveText(/^0[01]:[0-5]\d:\d\d$/);
  expect(await check()).toBe("PAID");
  await staff.dispose();

  // --- ending the parking early: the place is free, the money stays spent -------------------------
  await page.getByRole("button", { name: "Я виїхав — звільнити місце" }).click();
  await expect(page.getByText(/не повертаються/).first()).toBeVisible();
  await page.getByRole("button", { name: "Так, я виїхав" }).click();
  await expect(page.getByText("Активного паркування немає")).toBeVisible();
  await expect(page.getByText("Попередні сесії")).toBeVisible();

  // the money moved as expected: three orders paid, one payment declined
  const payments = await withDb((db) =>
    db.query(
      "SELECT status, target_type, count(*)::int AS n FROM payments GROUP BY status, target_type ORDER BY status",
    ),
  );
  expect(payments.rows).toEqual([
    { status: "FAILED", target_type: "order", n: 1 },
    { status: "SUCCEEDED", target_type: "order", n: 3 },
  ]);
  // only the brand and the last 4 digits are kept, never the number
  const cards = await withDb((db) =>
    db.query(
      "SELECT DISTINCT card_brand, card_last4 FROM payments WHERE status = 'SUCCEEDED' ORDER BY 2",
    ),
  );
  expect(cards.rows).toEqual([
    { card_brand: "visa", card_last4: "3220" },
    { card_brand: "visa", card_last4: "4242" },
  ]);

  // --- payment history ----------------------------------------------------------------------------
  await page.getByRole("link", { name: "Платежі" }).click();
  await expect(page.getByText("Історія платежів")).toBeVisible();
  await expect(page.getByText(/Паркування \(замовлення №\d+\)/).first()).toBeVisible();

  await logout(page);
  expect(errors).toEqual([]);
});

test("a visitor sees the choice of time, but has to sign in to pay", async ({ page }) => {
  await page.goto("/map");
  await page.waitForFunction(() => Boolean(window.__smartParkingMap?.loaded()));
  await zoomToCenter(page);
  await clickPaidSite(page);
  const card = page.getByTestId("site-card");
  await expect(card.getByText("Скільки часу потрібно?")).toBeVisible();
  await card.getByRole("link", { name: "Увійти й сплатити" }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
});

test("a visitor who is not signed in is asked to sign in, not shown an error", async ({ page }) => {
  for (const path of ["/app/session", "/app/payments", "/admin", "/inspector"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login\?next=/);
    await expect(page.getByRole("heading", { name: "З поверненням" })).toBeVisible();
  }
});
