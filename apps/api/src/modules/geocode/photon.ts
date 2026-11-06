// Address search. The rest of the app depends on the `Geocoder` interface only, so the
// provider can be replaced (or fail) without breaking anything: see service.ts.

export interface Place {
  /** Text shown to the user, e.g. "вулиця Драгоманова 50, Львів". */
  label: string;
  lat: number;
  lng: number;
  /** street | house | locality | other */
  kind: string;
}

export interface Geocoder {
  search(query: string, signal?: AbortSignal): Promise<Place[]>;
}

interface PhotonFeature {
  geometry?: { type?: string; coordinates?: [number, number] };
  properties?: Record<string, string | number | undefined>;
}

/** Lviv with a margin (same area as the OSRM data): results elsewhere are not useful here. */
const LVIV_BBOX = "23.83,49.73,24.19,49.94";

const str = (value: string | number | undefined): string | null =>
  value === undefined || value === "" ? null : String(value);

/** Turns a Photon (komoot) GeoJSON response into places; broken items are skipped. */
export function parsePhoton(json: unknown): Place[] {
  const features = (json as { features?: PhotonFeature[] } | null)?.features;
  if (!Array.isArray(features)) return [];

  const places: Place[] = [];
  for (const f of features) {
    const coords = f.geometry?.coordinates;
    const p = f.properties ?? {};
    if (
      !coords ||
      coords.length < 2 ||
      !Number.isFinite(coords[0]) ||
      !Number.isFinite(coords[1])
    ) {
      continue;
    }
    const street = str(p["street"]);
    const house = str(p["housenumber"]);
    const name = str(p["name"]);
    const first = street ? (house ? `${street} ${house}` : street) : name;
    if (!first) continue;
    // "name" of a house-number result is the place itself (a shop, a bank); keep both.
    const head = street && name && name !== street ? `${name}, ${first}` : first;
    const area = str(p["locality"]) ?? str(p["district"]);
    const city = str(p["city"]);
    const label = [head, area, city].filter((part): part is string => part !== null).join(", ");

    const type = str(p["type"]);
    places.push({
      label,
      lat: Number(coords[1].toFixed(6)),
      lng: Number(coords[0].toFixed(6)),
      kind:
        type === "street"
          ? "street"
          : type === "house"
            ? "house"
            : type === "locality"
              ? "locality"
              : "other",
    });
  }
  return places;
}

export class PhotonGeocoder implements Geocoder {
  constructor(
    private readonly baseUrl = "https://photon.komoot.io",
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async search(query: string, signal?: AbortSignal): Promise<Place[]> {
    const url = new URL("/api/", this.baseUrl);
    url.searchParams.set("q", query);
    url.searchParams.set("limit", "6");
    url.searchParams.set("bbox", LVIV_BBOX);
    const response = await this.fetchImpl(url, {
      // The public Photon asks API users to identify their application.
      headers: {
        "User-Agent": "smart-parking-coursework/0.1 (student project)",
        Accept: "application/json",
      },
      signal,
    });
    if (!response.ok) throw new Error(`Photon responded with HTTP ${response.status}`);
    return parsePhoton(await response.json());
  }
}
