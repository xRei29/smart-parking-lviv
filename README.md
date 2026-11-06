# Smart Parking Lviv

Кросплатформний сервіс муніципального паркування з пошуком оптимального місця паркування (курсова робота).
Повний опис проєкту — у [PLAN.md](PLAN.md), прийняті рішення — у [docs/DECISIONS.md](docs/DECISIONS.md), архітектура — у [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

> Поточний стан: Фаза 0 (каркас). Є порожні api та web, база з PostGIS і міграції. Функцій продукту ще немає.

## Вимоги

- Node.js 22
- pnpm 12.18.0 (`corepack enable` або `npm i -g pnpm`)
- Docker Desktop (Docker Compose v2)

## Швидкий старт

З кореня репозиторію (команди для PowerShell):

```powershell
# 1. Створити власний .env із шаблону (файл .env не потрапляє в git)
Copy-Item .env.example .env

# 2. Запустити базу PostgreSQL + PostGIS
docker compose --env-file .env -f infra/docker-compose.yml up -d --wait

# 3. Встановити залежності
pnpm install

# 4. Застосувати міграції та (поки порожній) сидинг
pnpm db:migrate
pnpm db:seed

# 5. Запустити api і web
pnpm dev
```

Для Linux/macOS у кроці 1 замість `Copy-Item` використайте `cp .env.example .env`.

Після запуску:

- веб: <http://localhost:5173> (має показати «Сервер і база працюють»)
- API: <http://localhost:3000/health> (відповідь `{"status":"ok","db":"up"}`)

Зупинити базу: `docker compose --env-file .env -f infra/docker-compose.yml down`.
Дані зберігаються у томі `pgdata`; додайте `-v`, щоб видалити і їх.

## Маршрутизатор OSRM (пішки та авто)

OSRM рахує час пішки й на авто по дорогах Львова. Він запускається окремо від бази, через профіль `osrm`,
тому базова команда з кроку 2 швидкого старту працює і без OSRM.

| Що запускаємо | Команда                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------- |
| Лише база     | `docker compose --env-file .env -f infra/docker-compose.yml up -d --wait`                |
| База і OSRM   | `docker compose --env-file .env -f infra/docker-compose.yml --profile osrm up -d --wait` |

Перед першим запуском з OSRM один раз підготуйте дані (завантаження ~0,9 ГБ, ~10–20 хв, ~1 ГБ на диску):

```powershell
pnpm osrm:prepare
```

Перевірка (координати у форматі `довгота,широта`; порт foot — 5001, car — 5002):

```powershell
# Маршрут пішки між двома точками в центрі: duration у секундах, distance у метрах
curl "http://localhost:5001/route/v1/foot/24.0315,49.8419;24.0260,49.8440?overview=false"

# Маршрут на авто
curl "http://localhost:5002/route/v1/driving/24.0315,49.8419;24.0260,49.8440?overview=false"

# Матриця часів пішки (секунди) між тими самими точками
curl "http://localhost:5001/table/v1/foot/24.0315,49.8419;24.0260,49.8440?annotations=duration"
```

У відповіді має бути `"code":"Ok"`. Приклад: пішки між цими точками ≈ 8 хв (≈ 670 м), авто ≈ 1,5 хв.

## Команди

| Команда             | Що робить                             |
| ------------------- | ------------------------------------- |
| `pnpm dev`          | запускає api та web разом             |
| `pnpm test`         | усі тести (Vitest)                    |
| `pnpm lint`         | ESLint                                |
| `pnpm format`       | форматує код Prettier                 |
| `pnpm format:check` | перевіряє форматування без змін       |
| `pnpm typecheck`    | перевірка типів TypeScript            |
| `pnpm build`        | збірка всіх пакетів                   |
| `pnpm db:migrate`   | застосовує міграції (`down` скасовує) |
| `pnpm db:seed`      | наповнює базу демо-даними (з Фази 1)  |

## Структура

```text
apps/api         Fastify API
apps/web         React + Vite
packages/domain  чиста бізнес-логіка (тарифи, оптимізатор)
infra            Docker Compose
docs             рішення та архітектура
```

## Що є демо-даними

Таблиця буде наповнена, коли з'являться дані (Фаза 1 і далі): тарифи, свята, зони паркування, завантаженість.
