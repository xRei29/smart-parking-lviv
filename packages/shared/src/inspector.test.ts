import { describe, expect, it } from "vitest";
import { createApiClient } from "./client";
import { createInspectorApi, verdictBasics } from "./inspector";
import { ApiRequestError } from "./types";

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function api(status: number, body: unknown) {
  const calls: { url: string; init?: RequestInit }[] = [];
  // a new Response each time: the body of one can be read only once
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return json(status, body);
  }) as unknown as typeof fetch;
  const client = createApiClient({ baseUrl: "http://s:3000", fetch: fetchImpl });
  return { inspector: createInspectorApi(client), calls };
}

describe("inspector api", () => {
  it("checks a plate, with the site when one is chosen", async () => {
    const { inspector, calls } = api(200, { plate: "KA1001DM", verdict: "PAID" });
    await inspector.checkPlate("KA 1001 DM", 7);
    expect(calls[0]!.url).toBe("http://s:3000/inspector/check?plate=KA%201001%20DM&siteId=7");
    await inspector.checkPlate("KA1001DM", null);
    expect(calls[1]!.url).toBe("http://s:3000/inspector/check?plate=KA1001DM");
  });

  it("writes a fine and returns it", async () => {
    const fine = { id: 5, plate: "KA1001DM", amountUah: 400 };
    const { inspector, calls } = api(201, { fine });
    expect(await inspector.issueFine({ plate: "KA1001DM", siteId: 7, note: "x" })).toEqual(fine);
    expect(calls[0]!.url).toBe("http://s:3000/inspector/fines");
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({
      plate: "KA1001DM",
      siteId: 7,
      note: "x",
    });
  });

  it("lists the overdue cars of a site", async () => {
    const { inspector, calls } = api(200, { cars: [{ sessionId: 1, plate: "A" }] });
    expect((await inspector.fetchExpiredCars(7)).cars).toHaveLength(1);
    expect(calls[0]!.url).toBe("http://s:3000/inspector/sites/7/expired");
  });

  it("turns a refusal (not an inspector) into an ApiRequestError", async () => {
    const { inspector } = api(403, { code: "forbidden", message: "no" });
    await expect(inspector.fetchExpiredCars(7)).rejects.toMatchObject({
      status: 403,
      code: "forbidden",
    });
    await expect(inspector.fetchExpiredCars(7)).rejects.toBeInstanceOf(ApiRequestError);
  });
});

describe("verdictBasics", () => {
  it("gives every verdict its own shape and word", () => {
    const all = (["PAID", "NOT_PAID", "NOT_REQUIRED"] as const).map(verdictBasics);
    expect(new Set(all.map((v) => v.icon)).size).toBe(3);
    expect(new Set(all.map((v) => v.textKey)).size).toBe(3);
  });
});
