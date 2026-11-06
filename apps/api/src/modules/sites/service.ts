import { dayTypeFor, isPaidAt, kyivTime } from "@smart-parking/domain";
import { notFound } from "../../errors.js";
import type { Bbox, SiteRow, SitesRepo, ZoneRow } from "./repo.js";

export interface SitesService {
  list(query: {
    bbox: Bbox | null;
    geometry: "full" | "centroid";
    limit: number;
  }): Promise<unknown>;
  get(id: number): Promise<unknown>;
  zones(): Promise<unknown>;
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

export function createSitesService(
  repo: SitesRepo,
  now: () => Date = () => new Date(),
): SitesService {
  /** "Now" in Lviv: which hour and day type the occupancy profile is read for. */
  async function context() {
    const holidays = new Set(await repo.holidays());
    const time = kyivTime(now());
    return { holidays, time, dayType: dayTypeFor(time, holidays) };
  }

  function properties(
    row: SiteRow,
    ctx: Awaited<ReturnType<typeof context>>,
    withDetails: boolean,
  ) {
    return {
      id: Number(row.id),
      code: row.code,
      source: row.source,
      name: row.name,
      address: row.address,
      kind: row.kind,
      zone: row.zone,
      zoneName: row.zoneName,
      color: row.zoneColor,
      rateUahPerHour: row.rateUahPerHour,
      scheduleText: row.scheduleText,
      paidNow: row.paidWindows ? isPaidAt(row.paidWindows, ctx.time, ctx.holidays) : false,
      capacity: row.capacity,
      capacityDisabled: row.capacityDisabled,
      // "official" = from the city catalog; "osm" = OSM tag; "modelled" = our 12% estimate
      sourceDisabled: row.sourceDisabled,
      quality: row.quality,
      evPlaces: row.evPlaces,
      occupancy: row.occupancy === null ? null : round3(row.occupancy),
      ...(withDetails ? { sector: row.sector, fee: row.fee, disabledGeo: row.disabledGeo } : {}),
    };
  }

  return {
    async list({ bbox, geometry, limit }) {
      const ctx = await context();
      const { rows, total } = await repo.list({
        bbox,
        geometry,
        limit,
        dayType: ctx.dayType,
        hour: ctx.time.hour,
      });
      return {
        type: "FeatureCollection",
        features: rows.map((row) => ({
          type: "Feature",
          id: Number(row.id),
          geometry: row.geometry,
          properties: properties(row, ctx, false),
        })),
        meta: {
          count: rows.length,
          total,
          truncated: total > rows.length,
          dayType: ctx.dayType,
          hour: ctx.time.hour,
          // Occupancy is simulated: the city publishes no live data.
          occupancyIsDemo: true,
        },
      };
    },

    async get(id) {
      const ctx = await context();
      const row = await repo.get(id, ctx.dayType, ctx.time.hour);
      if (!row) throw notFound("Майданчик");
      return {
        type: "Feature",
        id: Number(row.id),
        geometry: row.geometry,
        properties: {
          ...properties(row, ctx, true),
          paidWindows: row.paidWindows,
          occupancyIsDemo: true,
        },
      };
    },

    async zones() {
      const zones: ZoneRow[] = await repo.zones();
      return { zones };
    },
  };
}
