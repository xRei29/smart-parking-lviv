import * as SecureStore from "expo-secure-store";
import { apiBaseUrl } from "./config";
import { normalizeServerUrl } from "./lib/serverAddress";

export { normalizeServerUrl };

const KEY = "server";

let current: string | null = null;

/** The address of the server: the one the user saved, or the one the app was built with. */
export function getServerUrl(): string {
  return current ?? apiBaseUrl();
}

export function hasCustomServer(): boolean {
  return current !== null;
}

/** Reads the saved address at the start (a broken value is ignored). */
export async function loadServerUrl(): Promise<void> {
  try {
    const saved = await SecureStore.getItemAsync(KEY);
    current = saved ? normalizeServerUrl(saved) : null;
  } catch {
    current = null;
  }
}

/**
 * At the start: a saved address that does not answer, while the built-in one does, is dropped.
 * So a phone that once saved another address (another Wi-Fi) works again by itself; the address
 * can still be changed by hand for a network the app was not built for.
 */
export async function preferWorkingServer(timeoutMs = 3000): Promise<void> {
  if (current === null || current === apiBaseUrl()) return;
  const [saved, builtIn] = await Promise.all([
    checkServer(current, timeoutMs),
    checkServer(apiBaseUrl(), timeoutMs),
  ]);
  if (!saved && builtIn) await setServerUrl(null);
}

/** Saves the address; null goes back to the built-in one. */
export async function setServerUrl(url: string | null): Promise<void> {
  current = url;
  try {
    if (url) await SecureStore.setItemAsync(KEY, url);
    else await SecureStore.deleteItemAsync(KEY);
  } catch {
    // the address still works until the app is closed
  }
}

/** Asks the server if it is alive: true only for a real answer of our API. */
export async function checkServer(url: string, timeoutMs = 5000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${url}/health`, { signal: controller.signal });
    const body = (await response.json().catch(() => null)) as { status?: string } | null;
    return body?.status === "ok" || body?.status === "degraded";
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
