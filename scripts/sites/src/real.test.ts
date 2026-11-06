import { describe, expect, it } from "vitest";
import {
  convertGeometry,
  convertLot,
  importCatalog,
  toLonLat,
  zoneCode,
  type Lot,
} from "./real.js";

const baseLot: Lot = {
  id: 1,
  code: "B1000",
  slug: "osmomysla",
  zoneKey: "zone_1",
  zoneName: "I зона",
  zoneShort: "Зона B1",
  lat: 49.8447,
  lng: 24.029,
  price: 45,
  places: 6,
  type: "На вулиці",
  addr: " пл. Князя Ярослава Осмомисла ",
  sector: "1",
  disabledPlaces: 1,
  disabledGeo: [[49.84472, 24.02918]],
  evPlaces: 0,
  evGeo: [],
  schedule: "Щоденно 08:00–20:00",
  paths: {
    Zone1: [
      [49.8447, 24.0285],
      [49.84471, 24.02933],
    ],
  },
  forkPaths: [],
};

const zones = [
  {
    code: "В1",
    key: "zone_1",
    name: "I зона",
    shortName: "Зона B1",
    price: 45,
    color: "#E87D0D",
    schedule: "Щоденно 08:00–20:00",
  },
  {
    code: "В2",
    key: "zone_2",
    name: "II зона",
    shortName: "Зона B2",
    price: 35,
    color: "#009645",
    schedule: "Щоденно 08:00–20:00",
  },
];

describe("coordinates", () => {
  it("swaps [lat, lng] to GeoJSON [lng, lat] and rounds to 6 decimals", () => {
    expect(toLonLat([49.8447061188, 24.0289827929])).toEqual([24.028983, 49.844706]);
  });
});

describe("zone codes", () => {
  it("maps source keys to I..V and T", () => {
    expect(
      ["zone_1", "zone_2", "zone_3", "zone_4", "zone_5", "zone_tourist"].map(zoneCode),
    ).toEqual(["I", "II", "III", "IV", "V", "T"]);
    expect(() => zoneCode("zone_9")).toThrow(/Unknown zone/);
  });
});

describe("convertGeometry", () => {
  it("builds a MultiLineString from paths with swapped coordinates", () => {
    const g = convertGeometry(baseLot);
    expect(g.type).toBe("MultiLineString");
    expect(g.coordinates).toEqual([
      [
        [24.0285, 49.8447],
        [24.02933, 49.84471],
      ],
    ]);
  });

  it("appends fork paths after the main lines", () => {
    const lot: Lot = {
      ...baseLot,
      forkPaths: {
        Fork1: [
          [49.84, 24.03],
          [49.841, 24.031],
        ],
      },
    };
    const g = convertGeometry(lot);
    expect(g.type === "MultiLineString" && g.coordinates.length).toBe(2);
  });

  it("falls back to a Point when there are no usable lines", () => {
    expect(convertGeometry({ ...baseLot, paths: {}, forkPaths: [] })).toEqual({
      type: "Point",
      coordinates: [24.029, 49.8447],
    });
    expect(convertGeometry({ ...baseLot, paths: { Zone1: [[49.8, 24.0]] } }).type).toBe("Point");
  });
});

describe("convertLot", () => {
  it("maps fields to our site model", () => {
    const f = convertLot(baseLot);
    expect(f.properties).toMatchObject({
      code: "real:B1000",
      source: "real",
      name: "пл. Князя Ярослава Осмомисла",
      zone: "I",
      price_uah_per_hour: 45,
      capacity: 6,
      capacity_disabled: 1,
      source_disabled: "official",
      quality: "official",
      kind: "street",
      line_count: 1,
    });
    expect(f.properties.disabled_geo).toEqual([[24.02918, 49.84472]]);
  });

  it("recognizes covered parking", () => {
    expect(convertLot({ ...baseLot, type: "Критий паркінг" }).properties.kind).toBe("multi_storey");
  });
});

describe("importCatalog", () => {
  it("reports anomalies and keeps codes unique", () => {
    const second = { ...baseLot, id: 2, price: 30, schedule: "Пн.–пт. 08:00–20:00", places: 0 };
    const result = importCatalog({ lots: [baseLot, second], zones });
    expect(result.features.map((f) => f.properties.code)).toEqual(["real:B1000", "real:B1000-2"]);
    expect(result.anomalies.join("\n")).toMatch(/duplicate code B1000/);
    expect(result.anomalies.join("\n")).toMatch(/price 30 differs/);
    expect(result.anomalies.join("\n")).toMatch(/schedule/);
    expect(result.anomalies.join("\n")).toMatch(/zero places/);
    expect(result.zones[0]).toMatchObject({ code: "I", priceUahPerHour: 45 });
    expect(result.zones[0]!.paidWindow.days).toHaveLength(7);
  });
});
