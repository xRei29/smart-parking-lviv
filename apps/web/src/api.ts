export interface HealthResponse {
  status: "ok" | "degraded";
  db: "up" | "down";
}

/** Calls the API health endpoint. A 503 response still carries a valid body. */
export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch("/api/health");
  if (!response.ok && response.status !== 503) {
    throw new Error(`API responded with status ${response.status}`);
  }
  return (await response.json()) as HealthResponse;
}
