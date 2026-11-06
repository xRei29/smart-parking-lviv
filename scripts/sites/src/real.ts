// Converts the official lot catalog (snapshot of https://parking.lviv.ua/api/lots) into our
// site model. Pure functions only: no files, no network, easy to test.
import { parseSchedule, type PaidWindow } from "@smart-parking/domain";
import { z } from "zod";

// ---- input (source) schema ---------------------------------------------------------------

/** The source stores coordinates as [lat, lng] (not GeoJSON order!). */
const latLng = z.tuple([z.number(), z.number()]);
const polylines = z.union([z.record(z.string(), z.array(latLng)), z.array(z.never())]).nullish();

export const lotSchema = z.object({
  id: z.number(),
  code: z.string(),
  slug: z.string(),
  zoneKey: z.string(),
  zoneName: z.string(),
  zoneShort: z.string().nullish(),
  lat: z.number(),
  lng: z.number(),
  price: z.number(),
  places: z.number().int().nonnegative(),
  type: z.string(),
  addr: z.string().nullish(),
  sector: z.string().nullish(),
  disabledPlaces: z.number().int().nonnegative().nullish(),
  disabledGeo: z.array(latLng).nullish(),
  evPlaces: z.number().int().nonnegative().nullish(),
  evGeo: z.array(latLng).nullish(),
  schedule: z.string(),
  paths: polylines,
  forkPaths: polylines,
});

export const zoneSchema = z.object({
  code: z.string(),
  key: z.string(),
  name: z.string(),
  shortName: z.string(),
  price: z.number(),
  color: z.string(),
  schedule: z.string(),
});

export const catalogSchema = z.object({
  _snapshot: z.object({ fetchedAt: z.string(), sourceUrl: z.string() }).passthrough().optional(),
  lots: z.array(lotSchema),
  zones: z.array(zoneSchema),
});

export type Lot = z.infer<typeof lotSchema>;
export type SourceZone = z.infer<typeof zoneSchema>;

// ---- output model ------------------------------------------------------------------------

/** Our tariff zone codes: I..V and T for tourist-bus parking. */
const ZONE_CODES: Record<string, string> = {
  zone_1: "I",
  zone_2: "II",
  zone_3: "III",
  zone_4: "IV",
  zone_5: "V",
  zone_tourist: "T",
};

export interface TariffZoneRecord {
  code: string;
  key: string;
  name: string;
  shortName: string;
  color: string;
  priceUahPerHour: number;
  scheduleText: string;
  paidWindow: PaidWindow;
}

export type LonLat = [lng: number, lat: number];
export type SiteGeometry =
  { type: "Point"; coordinates: LonLat } | { type: "MultiLineString"; coordinates: LonLat[][] };

export interface RealSiteProperties {
  code: string;
  source: "real";
  external_id: number;
  slug: string;
  name: string;
  address: string | null;
  sector: string | null;
  kind: "street" | "multi_storey";
  zone: string;
  zone_key: string;
  price_uah_per_hour: number;
  schedule_text: string;
  capacity: number;
  capacity_disabled: number;
  source_disabled: "official";
  quality: "official";
  ev_places: number;
  disabled_geo: LonLat[];
  ev_geo: LonLat[];
  line_count: number;
  is_demo: false;
}

export interface RealSiteFeature {
  type: "Feature";
  properties: RealSiteProperties;
  geometry: SiteGeometry;
}

// ---- conversion --------------------------------------------------------------------------

/** [lat, lng] -> [lng, lat], rounded to 6 decimals (~0.1 m). */
export function toLonLat([lat, lng]: [number, number]): LonLat {
  return [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
}

export function zoneCode(zoneKey: string): string {
  const code = ZONE_CODES[zoneKey];
  if (!code) throw new Error(`Unknown zone key: "${zoneKey}"`);
  return code;
}

export function convertZone(zone: SourceZone): TariffZoneRecord {
  return {
    code: zoneCode(zone.key),
    key: zone.key,
    name: zone.name,
    shortName: zone.shortName,
    color: zone.color,
    priceUahPerHour: zone.price,
    scheduleText: zone.schedule,
    paidWindow: parseSchedule(zone.schedule),
  };
}

function lineValues(value: Lot["paths"]): [number, number][][] {
  if (!value || Array.isArray(value)) return [];
  return Object.values(value).filter((line) => line.length >= 2);
}

/** Main lines first, then fork (branch) lines; each as a GeoJSON line. */
export function convertGeometry(lot: Lot): SiteGeometry {
  const lines = [...lineValues(lot.paths), ...lineValues(lot.forkPaths)];
  if (lines.length === 0) return { type: "Point", coordinates: toLonLat([lot.lat, lot.lng]) };
  return { type: "MultiLineString", coordinates: lines.map((line) => line.map(toLonLat)) };
}

export function convertLot(lot: Lot, codeOverride?: string): RealSiteFeature {
  const geometry = convertGeometry(lot);
  return {
    type: "Feature",
    properties: {
      code: codeOverride ?? `real:${lot.code}`,
      source: "real",
      external_id: lot.id,
      slug: lot.slug,
      name: lot.addr?.trim() || lot.slug,
      address: lot.addr?.trim() || null,
      sector: lot.sector ?? null,
      kind: lot.type === "Критий паркінг" ? "multi_storey" : "street",
      zone: zoneCode(lot.zoneKey),
      zone_key: lot.zoneKey,
      price_uah_per_hour: lot.price,
      schedule_text: lot.schedule,
      capacity: lot.places,
      capacity_disabled: lot.disabledPlaces ?? 0,
      source_disabled: "official",
      quality: "official",
      ev_places: lot.evPlaces ?? 0,
      disabled_geo: (lot.disabledGeo ?? []).map(toLonLat),
      ev_geo: (lot.evGeo ?? []).map(toLonLat),
      line_count: geometry.type === "MultiLineString" ? geometry.coordinates.length : 0,
      is_demo: false,
    },
    geometry,
  };
}

// ---- whole catalog + quality report ------------------------------------------------------

export interface ImportResult {
  zones: TariffZoneRecord[];
  features: RealSiteFeature[];
  anomalies: string[];
}

export function importCatalog(raw: unknown): ImportResult {
  const catalog = catalogSchema.parse(raw);
  const zones = catalog.zones.map(convertZone);
  const zoneByKey = new Map(catalog.zones.map((z) => [z.key, z]));
  const anomalies: string[] = [];

  // Codes must be unique: a repeated source code gets the numeric id as a suffix.
  const seen = new Set<string>();
  const features = catalog.lots.map((lot) => {
    let code = `real:${lot.code}`;
    if (seen.has(code)) {
      code = `real:${lot.code}-${lot.id}`;
      anomalies.push(`duplicate code ${lot.code} (id ${lot.id}) -> stored as ${code}`);
    }
    seen.add(code);

    const zone = zoneByKey.get(lot.zoneKey);
    if (!zone) anomalies.push(`${lot.code}: zone ${lot.zoneKey} not in zones[]`);
    else {
      if (zone.price !== lot.price) {
        anomalies.push(`${lot.code}: price ${lot.price} differs from zone ${zone.price}`);
      }
      if (zone.schedule !== lot.schedule) {
        anomalies.push(
          `${lot.code}: schedule "${lot.schedule}" differs from zone "${zone.schedule}"`,
        );
      }
    }
    if (lot.places === 0) anomalies.push(`${lot.code}: zero places`);
    if ((lot.disabledPlaces ?? 0) > lot.places) {
      anomalies.push(`${lot.code}: disabled places exceed total places`);
    }
    if (convertGeometry(lot).type === "Point") anomalies.push(`${lot.code}: no lines, point only`);
    return convertLot(lot, code);
  });

  return { zones, features, anomalies };
}
