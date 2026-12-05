import { describe, expect, it } from "vitest";
import { createApiClient } from "./client";
import { ApiRequestError } from "./types";

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Fake fetch: answers by a script and records the calls. */
function scripted(answers: Record<string, Response[]>) {
  const calls: string[] = [];
  const impl = (async (url: string) => {
    calls.push(url);
    const queue = answers[url];
    if (!queue?.length) throw new Error(`unexpected call ${url}`);
    return queue.shift()!;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe("apiClient", () => {
  it("returns the JSON body of a successful call", async () => {
    const { impl } = scripted({ "/api/me": [json(200, { user: { id: 1 } })] });
    const client = createApiClient(impl);
    expect(await client.json("/me")).toEqual({ user: { id: 1 } });
  });

  it("asks a base-address function on every request (the app can change its server)", async () => {
    const { impl, calls } = scripted({
      "http://one:3000/me": [json(200, { n: 1 })],
      "http://two:3000/me": [json(200, { n: 2 })],
    });
    let server = "http://one:3000";
    const client = createApiClient({ baseUrl: () => server, fetch: impl });
    expect(await client.json("/me")).toEqual({ n: 1 });
    server = "http://two:3000";
    expect(await client.json("/me")).toEqual({ n: 2 });
    expect(calls).toEqual(["http://one:3000/me", "http://two:3000/me"]);
  });

  it("accepts an empty 204 answer (logout)", async () => {
    const { impl } = scripted({ "/api/auth/logout": [new Response(null, { status: 204 })] });
    const client = createApiClient(impl);
    expect(await client.post("/auth/logout")).toBeUndefined();
  });

  it("refreshes once after a 401 and repeats the request", async () => {
    const { impl, calls } = scripted({
      "/api/sessions/active": [json(401), json(200, { sessions: [] })],
      "/api/auth/refresh": [json(200)],
    });
    const client = createApiClient(impl);
    expect(await client.json("/sessions/active")).toEqual({ sessions: [] });
    expect(calls).toEqual(["/api/sessions/active", "/api/auth/refresh", "/api/sessions/active"]);
  });

  it("gives up with 401 when the refresh fails", async () => {
    const { impl, calls } = scripted({
      "/api/me": [json(401, { code: "unauthorized", message: "x" })],
      "/api/auth/refresh": [json(401)],
    });
    const client = createApiClient(impl);
    await expect(client.json("/me")).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    expect(calls).toHaveLength(2);
  });

  it("shares one refresh between parallel requests", async () => {
    const { impl, calls } = scripted({
      "/api/a": [json(401), json(200, { ok: "a" })],
      "/api/b": [json(401), json(200, { ok: "b" })],
      "/api/auth/refresh": [json(200)],
    });
    const client = createApiClient(impl);
    const [a, b] = await Promise.all([client.json("/a"), client.json("/b")]);
    expect([a, b]).toEqual([{ ok: "a" }, { ok: "b" }]);
    expect(calls.filter((c) => c === "/api/auth/refresh")).toHaveLength(1);
  });

  it("does not try to refresh when a login itself returns 401", async () => {
    const { impl, calls } = scripted({
      "/api/auth/demo-login": [json(401, { code: "invalid_credentials", message: "no" })],
    });
    const client = createApiClient(impl);
    await expect(client.post("/auth/demo-login", { role: "admin" })).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    expect(calls).toEqual(["/api/auth/demo-login"]);
  });

  it("turns API errors into ApiRequestError with the code", async () => {
    const { impl } = scripted({
      "/api/vehicles": [json(409, { code: "vehicle_taken", message: "taken", details: null })],
    });
    const client = createApiClient(impl);
    const error = await client.post("/vehicles", { plate: "A" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 409, code: "vehicle_taken" });
  });

  it("reports a network failure as status 0", async () => {
    const failing = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const client = createApiClient(failing);
    await expect(client.json("/me")).rejects.toMatchObject({ status: 0, code: "network" });
  });

  it("sends the JSON body and extra headers of a POST", async () => {
    let seen: RequestInit | undefined;
    const impl = (async (_url: string, init: RequestInit) => {
      seen = init;
      return json(201, { ok: true });
    }) as unknown as typeof fetch;
    const client = createApiClient(impl);
    await client.post("/payments", { targetId: 1 }, { "x-idempotency-key": "k-123456" });
    expect(seen?.method).toBe("POST");
    expect(seen?.body).toBe('{"targetId":1}');
    expect(seen?.headers).toMatchObject({
      "content-type": "application/json",
      "x-idempotency-key": "k-123456",
    });
  });
});
