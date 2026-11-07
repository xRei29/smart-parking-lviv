import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().positive().default(3000),
  // Address search provider (Photon). The public instance is free; self-host for heavy use.
  PHOTON_URL: z.string().url().default("https://photon.komoot.io"),
  // OSRM routing servers (docker compose --profile osrm). If they are down, the planner falls back to
  // straight-line estimates and reports `meta.degraded`.
  OSRM_FOOT_URL: z.string().url().default("http://localhost:5001"),
  OSRM_CAR_URL: z.string().url().default("http://localhost:5002"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  // Comma-separated list of allowed origins.
  CORS_ORIGINS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
});

export type Env = z.infer<typeof envSchema>;

/** Validates raw environment variables once, at startup; fails fast with a clear message. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}
