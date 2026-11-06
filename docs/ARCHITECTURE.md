# Архітектура

Поточний стан — Фази 0–1 (дані, API, карта). Документ доповнюватиметься разом із проєктом.

## Загальна схема

```text
Браузер --> web (Vite, :5173) --/api/*--> api (Fastify, :3000) --> PostgreSQL + PostGIS (:5433)
   |                                         |                          ^
   |                                         +--> Photon (пошук адрес)  |
   +--> плитки й шрифти OpenFreeMap          +--> @smart-parking/domain |
                                                                        |
OSRM foot (:5001), OSRM car (:5002) <-- (оптимізатор, Фаза 4)           |
scripts/sites, scripts/zones --> data/*.geojson --(pnpm db:seed)--------+
```

- **Модульний моноліт**: один сервер api, а не мікросервіси.
- У розробці Vite пересилає запити `/api/*` на api, тому CORS не заважає веб-розробці.
- Додаток під час роботи **не звертається** до parking.lviv.ua: офіційні дані — знімок у репозиторії.
- Зовнішні сервіси за інтерфейсами: `Geocoder` (Photon, збій → `degraded: true`); для відстаней буде `DistanceProvider` (OSRM + запасний Haversine, Фаза 4).

## Пакети

| Пакет             | Призначення                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------------- |
| `apps/api`        | HTTP API: `GET /health`, `/sites`, `/sites/:id`, `/zones`, `/geocode`; міграції й сидер Kysely.            |
| `apps/web`        | Інтерфейс: карта MapLibre (кластери, лінії, деталі, пошук адреси, пін), i18next.                           |
| `packages/domain` | Чистий TypeScript: місткість, парсинг OSM-тегів, завантаженість (демо), графіки оплати, час `Europe/Kyiv`. |
| `scripts/sites`   | Імпорт знімка міста, витяг і збірка OSM-доповнення.                                                        |
| `scripts/zones`   | Генератор демо-зон, спільні геометрія, ланцюжки вулиць і виключення (`roads.ts`).                          |

## Правила залежностей

- `web` та `api` можуть залежати від `domain`; `domain` не залежить ні від кого.
- У api шари йдуть згори вниз: routes → service → repo (модулі `sites` і `geocode`).
- Скрипти даних залежать від `domain` і `scripts/zones`; додаток від скриптів не залежить.

## База даних

- PostgreSQL 16 + PostGIS 3.4 у Docker.
- Таблиці: `tariffs`, `tariff_zones`, `holidays`, `parking_sites`, `zone_exclusions`, `parking_candidates`, `occupancy_profiles`.
- Зміни схеми тільки через міграції (`apps/api/src/db/migrations`); сидер повторюваний (upsert за `code`).
- Час у базі зберігається в UTC, бізнес-розрахунки — у `Europe/Kyiv`.
- Що саме є реальними, а що демо-даними — таблиця в [README](../README.md).

## Дані

```text
parking.lviv.ua/api/lots --(sites:fetch-real, разово)--> data/real/lots.snapshot.json
                          --(sites:import-real)--------> data/real/sites.real.geojson + zones.json
OpenStreetMap (lviv.osm.pbf) --(sites:extract, sites:build)--> data/osm/parking.sites.geojson
                                                          (відкидає все ближче 100 м до офіційних)
data/sites.real.geojson (необов'язковий, пріоритетний) + data/seed/holidays.json
                          --(db:seed)--> parking_sites, candidates, occupancy ...
```
