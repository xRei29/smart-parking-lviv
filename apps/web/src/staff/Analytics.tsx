import { keepPreviousData, useQuery } from "@tanstack/react-query";
import "maplibre-gl/dist/maplibre-gl.css";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Layer, Map, NavigationControl, Source } from "react-map-gl/maplibre";
import { loadMapStyle } from "../map/mapStyle";
import { formatUah } from "../plan/format";
import { useTheme } from "../theme/ThemeProvider";
import { fetchAnalytics, type Analytics } from "./staffApi";

const PERIODS = [7, 30, 90] as const;
/** Created once: a new import() on every render would restart the map. */
const MAPLIBRE = import("maplibre-gl");

/** Stacked bars: money from sessions and from fines, one bar per day. */
function RevenueChart({ data }: { data: Analytics["revenueByDay"] }) {
  const { t } = useTranslation();
  const width = 640;
  const height = 180;
  const left = 8;
  const bottom = 22;
  const max = Math.max(1, ...data.map((d) => d.sessionsUah + d.finesUah));
  const slot = (width - left) / data.length;
  const barWidth = Math.max(2, slot * 0.7);
  const scale = (value: number) => (value / max) * (height - bottom - 8);
  const every = Math.max(1, Math.ceil(data.length / 7));

  return (
    <figure>
      <svg
        role="img"
        aria-label={t("analytics.chartLabel")}
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
      >
        <line
          x1={left}
          x2={width}
          y1={height - bottom}
          y2={height - bottom}
          className="stroke-line"
        />
        {data.map((day, i) => {
          const x = left + i * slot + (slot - barWidth) / 2;
          const sessions = scale(day.sessionsUah);
          const fines = scale(day.finesUah);
          return (
            <g key={day.date}>
              <title>
                {day.date}: {formatUah(day.sessionsUah)} + {formatUah(day.finesUah)}
              </title>
              <rect
                x={x}
                y={height - bottom - sessions}
                width={barWidth}
                height={sessions}
                rx={1.5}
                className="fill-accent"
              />
              <rect
                x={x}
                y={height - bottom - sessions - fines}
                width={barWidth}
                height={fines}
                rx={1.5}
                className="fill-danger-text"
              />
              {i % every === 0 && (
                <text
                  x={x + barWidth / 2}
                  y={height - 6}
                  textAnchor="middle"
                  fontSize="10"
                  className="fill-ink-muted"
                >
                  {day.date.slice(5)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 flex gap-4 text-xs text-ink-muted">
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-accent" />
          {t("analytics.sessions")}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-danger-text" />
          {t("analytics.fines")}
        </span>
      </figcaption>
    </figure>
  );
}

/** One horizontal bar per zone: how much each zone earned. */
function ZoneBars({ zones }: { zones: Analytics["revenueByZone"] }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...zones.map((z) => z.sessionsUah + z.finesUah));
  if (zones.length === 0) return <p className="text-sm text-ink-muted">{t("analytics.noData")}</p>;
  return (
    <ul className="space-y-2">
      {zones.map((zone) => {
        const total = zone.sessionsUah + zone.finesUah;
        return (
          <li key={zone.zone}>
            <div className="flex justify-between text-sm">
              <span className="font-semibold">{zone.zoneName}</span>
              <span className="tabular">{formatUah(total)}</span>
            </div>
            <div
              role="img"
              aria-label={`${zone.zoneName}: ${formatUah(total)}`}
              className="mt-1 h-2 overflow-hidden rounded-full bg-line"
            >
              <div
                className="h-full rounded-full"
                style={{ width: `${(total / max) * 100}%`, background: zone.color }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** A heat map of the places where fines are written, with the same data as a list. */
function HotspotMap({ spots }: { spots: Analytics["hotspots"] }) {
  const { t } = useTranslation();
  const { resolved: theme } = useTheme();
  const style = useQuery({
    queryKey: ["map-style", theme],
    queryFn: () => loadMapStyle(theme),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
  const points = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: spots.map((s) => ({
        type: "Feature" as const,
        properties: { weight: s.fines },
        geometry: { type: "Point" as const, coordinates: [s.lng, s.lat] },
      })),
    }),
    [spots],
  );
  const top = Math.max(1, ...spots.map((s) => s.fines));

  return (
    <div className="space-y-4">
      <div className="relative h-[26rem] overflow-hidden rounded-card border border-line">
        {style.data ? (
          <Map
            mapLib={MAPLIBRE}
            mapStyle={style.data}
            initialViewState={{ longitude: 24.0315, latitude: 49.8419, zoom: 12.2 }}
            minZoom={10}
            maxZoom={17}
            attributionControl={{ compact: true }}
            style={{ width: "100%", height: "100%" }}
          >
            <NavigationControl position="top-right" showCompass={false} />
            <Source id="hotspots" type="geojson" data={points}>
              <Layer
                id="hotspots-heat"
                type="heatmap"
                paint={{
                  "heatmap-weight": ["interpolate", ["linear"], ["get", "weight"], 0, 0, top, 1],
                  "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 10, 18, 16, 60],
                  "heatmap-intensity": 1.2,
                  "heatmap-color": [
                    "interpolate",
                    ["linear"],
                    ["heatmap-density"],
                    0,
                    "rgba(227,176,91,0)",
                    0.3,
                    "rgba(227,176,91,0.55)",
                    0.6,
                    "rgba(240,120,60,0.8)",
                    1,
                    "rgba(220,38,38,0.95)",
                  ],
                }}
              />
            </Source>
          </Map>
        ) : (
          <div className="h-full bg-surface-muted" aria-busy="true" />
        )}
      </div>
      <div>
        <p className="eyebrow mb-2">{t("analytics.worst")}</p>
        {spots.length === 0 ? (
          <p className="text-sm text-ink-muted">{t("analytics.noFines")}</p>
        ) : (
          <ol className="space-y-1.5 text-sm">
            {spots.slice(0, 6).map((spot, index) => (
              <li key={spot.siteId} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">
                  <span className="mr-2 text-ink-muted tabular">{index + 1}.</span>
                  {spot.name}
                </span>
                <span className="font-semibold tabular">{spot.fines}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

/** Revenue and the places of violations, for the administrator. */
export function Analytics() {
  const { t } = useTranslation();
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const query = useQuery({
    queryKey: ["admin", "analytics", days],
    queryFn: () => fetchAnalytics(days),
    placeholderData: keepPreviousData,
  });

  return (
    <section aria-labelledby="analytics-title" className="mt-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="analytics-title" className="text-xl font-bold">
          {t("analytics.title")}
        </h3>
        <div
          role="group"
          aria-label={t("analytics.period")}
          className="flex rounded-control bg-surface-sunken p-1"
        >
          {PERIODS.map((period) => (
            <button
              key={period}
              type="button"
              aria-pressed={days === period}
              onClick={() => setDays(period)}
              className={`rounded-lg px-3 text-sm font-semibold ${
                days === period ? "bg-surface text-accent shadow-card" : "text-ink-muted"
              }`}
            >
              {t("analytics.days", { n: period })}
            </button>
          ))}
        </div>
      </div>

      {query.isPending && <p className="text-sm text-ink-muted">{t("account.loading")}</p>}
      {query.isError && (
        <p role="alert" className="text-sm text-warning-text">
          {t("account.loadError")}
        </p>
      )}
      {query.data && (
        <>
          <div className="grid items-start gap-8 xl:grid-cols-2">
            <div className="space-y-6">
              <dl className="grid grid-cols-3 gap-3">
                <div>
                  <dt className="eyebrow">{t("analytics.sessions")}</dt>
                  <dd className="font-display text-2xl font-extrabold tabular">
                    {formatUah(query.data.totals.sessionsUah)}
                  </dd>
                </div>
                <div>
                  <dt className="eyebrow">{t("analytics.fines")}</dt>
                  <dd className="font-display text-2xl font-extrabold tabular">
                    {formatUah(query.data.totals.finesUah)}
                  </dd>
                </div>
                <div>
                  <dt className="eyebrow">{t("analytics.finesCount")}</dt>
                  <dd className="font-display text-2xl font-extrabold tabular">
                    {query.data.totals.fines}
                  </dd>
                </div>
              </dl>
              <RevenueChart data={query.data.revenueByDay} />
              <div>
                <p className="eyebrow mb-2">{t("analytics.byZone")}</p>
                <ZoneBars zones={query.data.revenueByZone} />
              </div>
            </div>
            <div>
              <p className="eyebrow mb-2">{t("analytics.hotspots")}</p>
              <HotspotMap spots={query.data.hotspots} />
            </div>
          </div>
        </>
      )}
    </section>
  );
}
