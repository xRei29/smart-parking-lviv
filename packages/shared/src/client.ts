import { ApiRequestError } from "./types";

type FetchLike = typeof fetch;

/** The two tokens an app keeps after signing in (the site keeps them in cookies instead). */
export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

/** Where an app keeps its tokens. The site does not use this: its session lives in cookies. */
export interface TokenStore {
  get(): Promise<Tokens | null> | Tokens | null;
  set(tokens: Tokens | null): Promise<void> | void;
}

export interface ApiClientOptions {
  /**
   * Prefix of every path: "/api" on the site, "http://host:3000" in the app. A function is asked
   * on every request: the app lets the user change the server address while it runs.
   */
  baseUrl?: string | (() => string);
  fetch?: FetchLike;
  /** Without it the client works with cookies (the site); with it, with Bearer tokens (the app). */
  tokens?: TokenStore;
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** Answers of the sign-in routes carry the tokens: the app saves them. */
function tokensIn(body: unknown): Tokens | null {
  const t = body as Partial<Tokens> | null;
  return t && typeof t.accessToken === "string" && typeof t.refreshToken === "string"
    ? { accessToken: t.accessToken, refreshToken: t.refreshToken }
    : null;
}

/**
 * Calls the API. When the short-lived access token has expired (401), it asks `/auth/refresh` once
 * and repeats the request, so the user is not thrown out mid-session. Parallel requests that all
 * get 401 share one refresh.
 *
 * Cookie mode (the site): the browser sends the cookies, the refresh body is empty.
 * Token mode (the app): the access token goes in `Authorization`, the refresh token in the body
 * of `/auth/refresh`, and new tokens from any sign-in answer are saved in the store.
 */
export function createApiClient(options: ApiClientOptions | FetchLike = {}) {
  // A bare fetch function is still accepted (the old way of creating the client).
  const opts: ApiClientOptions = typeof options === "function" ? { fetch: options } : options;
  const baseOption = opts.baseUrl ?? "/api";
  const baseUrl = (): string => (typeof baseOption === "function" ? baseOption() : baseOption);
  const fetchImpl: FetchLike = opts.fetch ?? ((...args) => fetch(...args));
  const store = opts.tokens;
  let refreshing: Promise<boolean> | null = null;

  const refresh = (): Promise<boolean> => {
    refreshing ??= (async () => {
      try {
        const current = store ? await store.get() : null;
        if (store && !current) return false;
        const response = await fetchImpl(`${baseUrl()}/auth/refresh`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(current ? { refreshToken: current.refreshToken } : {}),
        });
        if (!response.ok) {
          // the refresh token is dead: the app must sign in again
          if (store && (response.status === 401 || response.status === 403)) await store.set(null);
          return false;
        }
        const fresh = store ? tokensIn(await response.json().catch(() => null)) : null;
        if (store && fresh) await store.set(fresh);
        return store ? fresh !== null : true;
      } catch {
        return false;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  };

  async function send(path: string, init: RequestInit): Promise<Response> {
    // plain objects only: that is what every call of this client passes
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined),
    };
    const current = store ? await store.get() : null;
    if (current && !Object.keys(headers).some((name) => name.toLowerCase() === "authorization")) {
      headers["authorization"] = `Bearer ${current.accessToken}`;
    }
    try {
      return await fetchImpl(`${baseUrl()}${path}`, { ...init, headers });
    } catch {
      throw new ApiRequestError(0, "network", "network error");
    }
  }

  /** Returns the response; throws ApiRequestError for anything but 2xx. */
  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    let response = await send(path, init);
    // Do not refresh for the auth calls themselves: a 401 there means wrong credentials.
    if (response.status === 401 && !path.startsWith("/auth/") && (await refresh())) {
      response = await send(path, init);
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        code?: string;
        message?: string;
      } | null;
      throw new ApiRequestError(
        response.status,
        body?.code ?? "unknown",
        body?.message ?? `HTTP ${response.status}`,
        body,
      );
    }
    return response;
  }

  const client = {
    request,
    async json<T>(path: string, init: RequestInit = {}): Promise<T> {
      const response = await request(path, init);
      // 204 No Content (logout) has no body to parse.
      if (response.status === 204) return undefined as T;
      const body = (await response.json()) as T;
      if (store && path.startsWith("/auth/")) {
        const fresh = tokensIn(body);
        if (fresh) await store.set(fresh);
      }
      return body;
    },
    async post<T>(path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
      let payload = body ?? {};
      // the app ends the session by giving the server its refresh token, and forgets the tokens
      if (store && path === "/auth/logout") {
        const current = await store.get();
        payload = current ? { refreshToken: current.refreshToken } : {};
        try {
          return await client.json<T>(path, {
            method: "POST",
            headers: { "content-type": "application/json", ...headers },
            body: JSON.stringify(payload),
          });
        } finally {
          await store.set(null);
        }
      }
      return client.json<T>(path, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(payload),
      });
    },
    put<T>(path: string, body?: unknown): Promise<T> {
      return client.json<T>(path, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
    },
    delete<T>(path: string): Promise<T> {
      return client.json<T>(path, { method: "DELETE" });
    },
  };
  return client;
}
