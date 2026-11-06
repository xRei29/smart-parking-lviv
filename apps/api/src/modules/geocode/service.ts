import type { Geocoder, Place } from "./photon.js";

export interface GeocodeResult {
  results: Place[];
  /** True when the search provider failed: the client falls back to "drop a pin on the map". */
  degraded: boolean;
}

export interface GeocodeService {
  search(query: string): Promise<GeocodeResult>;
}

interface Options {
  /** How long to wait for the provider, ms. */
  timeoutMs?: number;
  /** How long a cached answer lives, ms. */
  ttlMs?: number;
  maxCacheEntries?: number;
  now?: () => number;
}

/**
 * Wraps a Geocoder with a timeout, a small cache (the public Photon asks for fair use)
 * and a fallback: a failure never becomes an error for the user, only `degraded: true`.
 */
export function createGeocodeService(geocoder: Geocoder, options: Options = {}): GeocodeService {
  const { timeoutMs = 4000, ttlMs = 10 * 60_000, maxCacheEntries = 500, now = Date.now } = options;
  const cache = new Map<string, { at: number; results: Place[] }>();

  return {
    async search(query) {
      const key = query.trim().toLowerCase();
      const hit = cache.get(key);
      if (hit && now() - hit.at < ttlMs) return { results: hit.results, degraded: false };

      try {
        const results = await geocoder.search(query.trim(), AbortSignal.timeout(timeoutMs));
        if (cache.size >= maxCacheEntries) cache.delete(cache.keys().next().value as string);
        cache.set(key, { at: now(), results });
        return { results, degraded: false };
      } catch {
        // Do not cache failures: the next try may work.
        return { results: [], degraded: true };
      }
    },
  };
}
