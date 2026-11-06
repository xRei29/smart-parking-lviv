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
