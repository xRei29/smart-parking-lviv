import { ApiRequestError } from "../api";

type FetchLike = typeof fetch;

/**
 * Calls the API with the session cookie. When the short-lived access token has expired (401),
 * it asks `/auth/refresh` once and repeats the request, so the user is not thrown out mid-session.
 * Parallel requests that all get 401 share one refresh.
 */
export function createApiClient(fetchImpl: FetchLike = (...args) => fetch(...args)) {
  let refreshing: Promise<boolean> | null = null;

  const refresh = (): Promise<boolean> => {
    refreshing ??= fetchImpl("/api/auth/refresh", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    })
      .then((response) => response.ok)
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  };

  async function send(path: string, init: RequestInit): Promise<Response> {
    try {
      return await fetchImpl(`/api${path}`, init);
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

  return {
    request,
    async json<T>(path: string, init: RequestInit = {}): Promise<T> {
      const response = await request(path, init);
      // 204 No Content (logout) has no body to parse.
      if (response.status === 204) return undefined as T;
      return (await response.json()) as T;
    },
    post<T>(path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
      return this.json<T>(path, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body ?? {}),
      });
    },
    put<T>(path: string, body?: unknown): Promise<T> {
      return this.json<T>(path, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
    },
    delete<T>(path: string): Promise<T> {
      return this.json<T>(path, { method: "DELETE" });
    },
  };
}

export const apiClient = createApiClient();
