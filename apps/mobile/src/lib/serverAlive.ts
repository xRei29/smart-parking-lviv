/**
 * Is the answer of `GET /health` the answer of our server? 200 is a healthy server and 503 one whose
 * database is down: both mean "the server is reachable", which is all the app needs to try its
 * requests. Anything else (a router page, a captive portal, a proxy error) does not.
 */
export function serverAlive(status: number): boolean {
  return status === 200 || status === 503;
}
