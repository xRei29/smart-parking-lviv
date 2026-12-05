// Pure part of the server address handling (no phone modules: it is tested with vitest).

/**
 * What the user typed -> an address the app can call, or null when it is not an address.
 * "192.168.0.5" -> "http://192.168.0.5:3000", "http://pc:4000/" -> "http://pc:4000".
 */
export function normalizeServerUrl(input: string): string | null {
  if (/^https?:\/*$/i.test(input.trim())) return null; // only a scheme, no host
  const text = input.trim().replace(/\/+$/, "");
  if (!text) return null;
  const withScheme = /^https?:\/\//i.test(text) ? text : `http://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(url.hostname) || url.pathname !== "/") return null;
  // without a port the API's own port is meant (only an https address may leave it out)
  const port = url.port || (url.protocol === "https:" ? "" : "3000");
  return `${url.protocol}//${url.hostname}${port ? `:${port}` : ""}`;
}
