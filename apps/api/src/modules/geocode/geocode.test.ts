import { describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { parsePhoton, PhotonGeocoder, type Geocoder } from "./photon.js";
import { createGeocodeService } from "./service.js";

const photonResponse = {
  type: "FeatureCollection",
  features: [
    {
      geometry: { type: "Point", coordinates: [24.0317099, 49.8350245] },
      properties: {
        type: "street",
        name: "вулиця Михайла Драгоманова",
        locality: "Хорущина",
        district: "Середмістя",
        city: "Львів",
      },
    },
    {
      geometry: { type: "Point", coordinates: [24.03, 49.84] },
      properties: {
        type: "house",
        name: "Банк",
        street: "проспект Свободи",
        housenumber: "5",
        city: "Львів",
      },
    },
    { geometry: { type: "Point", coordinates: [24.0, 49.8] }, properties: {} },
    { geometry: { type: "Point" }, properties: { name: "Без координат" } },
  ],
};

describe("parsePhoton", () => {
  it("builds readable labels and rounds coordinates", () => {
    const places = parsePhoton(photonResponse);
    expect(places).toHaveLength(2);
    expect(places[0]).toEqual({
      label: "вулиця Михайла Драгоманова, Хорущина, Львів",
      lat: 49.835025,
      lng: 24.03171,
      kind: "street",
    });
    expect(places[1]!.label).toBe("Банк, проспект Свободи 5, Львів");
    expect(places[1]!.kind).toBe("house");
  });

  it("skips items without coordinates or name, and tolerates garbage", () => {
    expect(parsePhoton({ features: [{ properties: { name: "x" } }] })).toEqual([]);
    expect(parsePhoton(null)).toEqual([]);
    expect(parsePhoton({ features: "nope" })).toEqual([]);
  });
});

describe("PhotonGeocoder", () => {
  it("sends the query, a Lviv bbox and an identifying User-Agent", async () => {
    let seen: { url: string; ua: string | null } | null = null;
    const fakeFetch = (async (url: URL, init?: RequestInit) => {
      seen = { url: String(url), ua: new Headers(init?.headers).get("User-Agent") };
      return new Response(JSON.stringify(photonResponse), { status: 200 });
    }) as unknown as typeof fetch;
    const places = await new PhotonGeocoder("https://photon.example", fakeFetch).search(
      "Драгоманова",
    );
    expect(places).toHaveLength(2);
    expect(seen!.url).toContain("https://photon.example/api/?q=");
    expect(seen!.url).toContain("bbox=23.83");
    expect(seen!.ua).toContain("smart-parking");
  });

  it("throws on a non-200 answer", async () => {
    const failing = (async () => new Response("no", { status: 503 })) as unknown as typeof fetch;
    await expect(
      new PhotonGeocoder("https://photon.example", failing).search("abc"),
    ).rejects.toThrow(/503/);
  });
});

function countingGeocoder(
  impl: () => Promise<{ label: string; lat: number; lng: number; kind: string }[]>,
) {
  let calls = 0;
  const geocoder: Geocoder = {
    search: async () => {
      calls++;
      return impl();
    },
  };
  return { geocoder, calls: () => calls };
}

describe("geocode service", () => {
  const place = { label: "вулиця Лисенка, Львів", lat: 49.84, lng: 24.04, kind: "street" };

  it("caches answers for the same query (case and spaces ignored)", async () => {
    const { geocoder, calls } = countingGeocoder(async () => [place]);
    const service = createGeocodeService(geocoder);
    await service.search("Лисенка");
    const second = await service.search("  лисенка ");
    expect(second).toEqual({ results: [place], degraded: false });
    expect(calls()).toBe(1);
  });

  it("expires the cache", async () => {
    let time = 0;
    const { geocoder, calls } = countingGeocoder(async () => [place]);
    const service = createGeocodeService(geocoder, { ttlMs: 1000, now: () => time });
    await service.search("Лисенка");
    time = 1500;
    await service.search("Лисенка");
    expect(calls()).toBe(2);
  });

  it("returns degraded=true instead of failing, and does not cache the failure", async () => {
    let fail = true;
    const { geocoder, calls } = countingGeocoder(async () => {
      if (fail) throw new Error("provider down");
      return [place];
    });
    const service = createGeocodeService(geocoder);
    expect(await service.search("Лисенка")).toEqual({ results: [], degraded: true });
    fail = false;
    expect(await service.search("Лисенка")).toEqual({ results: [place], degraded: false });
    expect(calls()).toBe(2);
  });
});

describe("GET /geocode", () => {
  async function app(geocoder: Geocoder) {
    return buildApp({
      corsOrigins: [],
      checkDb: async () => {},
      geocode: createGeocodeService(geocoder),
    });
  }

  it("returns places", async () => {
    const place = { label: "вулиця Лисенка, Львів", lat: 49.84, lng: 24.04, kind: "street" };
    const response = await (
      await app({ search: async () => [place] })
    ).inject({
      method: "GET",
      url: `/geocode?q=${encodeURIComponent("Лисенка")}`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ results: [place], degraded: false });
  });

  it("answers 200 with degraded=true when the provider fails", async () => {
    const failing: Geocoder = {
      search: async () => {
        throw new Error("down");
      },
    };
    const response = await (
      await app(failing)
    ).inject({ method: "GET", url: "/geocode?q=Лисенка" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ results: [], degraded: true });
  });

  it.each(["", "q=ab", `q=${"x".repeat(101)}`])(
    "rejects a bad query (%s) in the standard format",
    async (query) => {
      const response = await (
        await app({ search: async () => [] })
      ).inject({
        method: "GET",
        url: `/geocode?${query}`,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().code).toBe("invalid_request");
    },
  );
});
