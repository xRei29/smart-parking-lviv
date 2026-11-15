# Архітектура

Стан: усі фази MVP виконано (0–10). Документ описує систему такою, якою вона є.

## Загальна схема

```text
Браузер --> web (Vite, :5173) --/api/*--> api (Fastify, :3000) --> PostgreSQL + PostGIS (:5433)
   |                                         |                          ^
   |                                         +--> Photon (пошук адрес)  |
   +--> плитки й шрифти OpenFreeMap          +--> OSRM foot (:5001)     |
        (стиль і іконки збережено локально)  +--> OSRM car  (:5002)     |
                                             +--> @smart-parking/domain |
scripts/sites, scripts/zones --> data/*.geojson --(pnpm db:seed)--------+
scripts/experiments --> (БД, OSRM) --> docs/experiments
```

- **Модульний моноліт**: один сервер api, а не мікросервіси.
- У розробці Vite пересилає запити `/api/*` на api, тому CORS і cookie працюють з одного джерела.
- Додаток під час роботи **не звертається** до parking.lviv.ua: офіційні дані — знімок у репозиторії.
- Кожна зовнішня залежність стоїть за інтерфейсом із запасним варіантом (PLAN, правило 7):

| Залежність  | Інтерфейс          | Основна реалізація   | Запасний варіант                                   |
| ----------- | ------------------ | -------------------- | -------------------------------------------------- |
| Відстані    | `DistanceProvider` | `OsrmProvider`       | `HaversineProvider` (пряма × 1,3); `meta.degraded` |
| Пошук адрес | `Geocoder`         | `PhotonGeocoder`     | `degraded: true`, пін на карті                     |
| Оплата      | `PaymentGateway`   | `FakePaymentGateway` | (реальні шлюзи — поза MVP)                         |

## Пакети

| Пакет                 | Призначення                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`            | HTTP API, міграції й сидер Kysely; модулі `sites`, `geocode`, `plans`, `auth`, `vehicles`, `sessions`, `payments`, `fines`, `inspector`, `admin`. |
| `apps/web`            | Інтерфейс: карта MapLibre, планувальник, екрани водія (сесія, гараж, платежі, штрафи), інспектора й адміна; i18next (uk).                         |
| `packages/domain`     | Чиста логіка без БД і мережі: `computeFee`, оптимізатор (`optimizer.ts`, `planner.ts`), відстані, штрафи, номери, місткість, завантаженість.      |
| `scripts/sites`       | Імпорт знімка міста, витяг і збірка OSM-доповнення.                                                                                               |
| `scripts/zones`       | Генератор демо-зон, спільні геометрія й виключення.                                                                                               |
| `scripts/experiments` | Експерименти B1–B4 (сценарії, алгоритми, статистика, звіти) і навантажувальний тест.                                                              |
| `e2e`                 | Наскрізні тести Playwright.                                                                                                                       |

## Правила залежностей

- `web` та `api` можуть залежати від `domain`; `domain` не залежить ні від кого.
- У api шари йдуть згори вниз: `routes → service → repo`. Модуль `plans` залежить від `domain` та інтерфейсу `DistanceProvider`.
- Скрипти залежать від `domain`; `scripts/experiments` для читання кандидатів використовує репозиторій `plans` з api. Додаток від скриптів не залежить.

## Оптимізатор

```text
POST /plans
  → кандидати (ST_DWithin, до 400; радіус залежить від ліміту ходьби) apps/api/.../plans/repo.ts
  → матриці пішки «кандидати × точки», «точки × точки» (OSRM)     DistanceProvider
  → для v ∈ {0.5, 1.5, 4, v користувача}:                          packages/domain/src/planner.ts
       rankAllGroups   — топ-5 парковок для кожного інтервалу послідовних точок
  → матриця авто лише для парковок із топів
  → assemblePlan      — динамічне програмування по межах груп: спершу найменша кількість
                        парковок, потім вартість («спершу одна парковка»)
  → evaluatePlan      — точний час (переїзд + перепаркування), єдина вартість
  → choosePlans       — дублікати прибираються; мітки balanced / economy / closest
```

Допустима група: кожен окремий перехід (парковка → точка, точка → точка) не довший за «готовий йти пішки» (за замовчуванням 15 хв). Формули — `Cost(p, G) = Fee + v · (Walk + Search)`, `T_stay = 1.1 · Σ перебування + Walk`, `Search = 15 · occ⁴`; заморожено тестом `frozen.test.ts` ([FROZEN.md](FROZEN.md)).

## Безпека

- Ролі `driver` / `inspector` / `admin` перевіряються на сервері для кожного захищеного ендпоінта (`requireAuth(...ролі)`).
- Access-токен — JWT на 15 хв; refresh — випадковий, одноразовий (ротація), у БД лише його SHA-256. Токени і в cookie (httpOnly), і в `Authorization: Bearer`.
- ПІБ і номери авто шифруються AES-256-GCM; пошук номера — за `HMAC-SHA256(normalize(plate))`.
- Платежі ідемпотентні: `UNIQUE(user_id, idempotency_key)` і не більше одного «живого» платежу на об'єкт — у Postgres, не в кеші.
- Паролі інспектора й адміна — argon2id; `POST /plans` і `/auth/*` обмежені за частотою.

## База даних

- PostgreSQL 16 + PostGIS 3.4 у Docker; 11 міграцій (`apps/api/src/db/migrations`), сидер повторюваний.
- Тарифи й карта: `tariffs`, `tariff_zones`, `holidays`, `parking_sites`, `zone_exclusions`, `parking_candidates`, `occupancy_profiles`.
- Оптимізатор: `plan_requests` (журнал запитів).
- Користувачі: `users`, `refresh_tokens`, `vehicles`, `user_vehicles`.
- Сесії, гроші, контроль: `parking_orders`, `parking_sessions`, `payments`, `fines`.
- Обмеження цілісності в БД: одна активна сесія на авто (прострочену закриває наступне замовлення), одне активне авто на користувача, один власник авто, один «живий» платіж на об'єкт.
- Час у базі зберігається в UTC, бізнес-розрахунки — у `Europe/Kyiv`.
- Що є реальними, а що демо-даними — таблиця в [README](../README.md).

## Дані

```text
parking.lviv.ua/api/lots --(sites:fetch-real, разово)--> data/real/lots.snapshot.json
                          --(sites:import-real)--------> data/real/sites.real.geojson + zones.json
OpenStreetMap (lviv.osm.pbf) --(sites:extract, sites:build)--> data/osm/parking.sites.geojson
                                                          (відкидає все ближче 100 м до офіційних)
data/sites.real.geojson (необов'язковий, пріоритетний) + data/seed/holidays.json
                          --(db:seed)--> parking_sites, candidates, occupancy, демо-акаунти
```

## Тестування

| Рівень       | Інструмент            | Що покриває                                                                     |
| ------------ | --------------------- | ------------------------------------------------------------------------------- |
| Unit         | Vitest                | тарифи, місткість, оптимізатор, планувальник, штрафи, номери, клієнтська логіка |
| Property     | fast-check            | інваріанти `computeFee`                                                         |
| Integration  | Vitest + Postgres     | репозиторії, ідемпотентність платежів, зміна тарифу → ціна, ролі                |
| «Заморозка»  | Vitest                | незмінність формул оптимізатора                                                 |
| E2E          | Playwright            | вхід, планування, сесія, оплата, інспектор, адмін, стани помилок, адаптив       |
| Експерименти | `scripts/experiments` | B1–B4 на 300 сценаріях, навантаження на `POST /plans`                           |
