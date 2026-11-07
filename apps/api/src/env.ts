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
  // Anonymous POST /plans limit per IP and minute (raise it only for load tests).
  PLANS_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(30),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  // Secrets (PLAN section 10). Generate real values with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  // AES-256-GCM key for personal data: 32 bytes as 64 hex characters.
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, "ENCRYPTION_KEY must be 64 hex characters"),
  // HMAC key for plate hashes.
  SERVER_SECRET: z.string().min(32, "SERVER_SECRET must be at least 32 characters"),
  // Passwords of the demo inspector and admin; without them those demo accounts are not created.
  DEMO_INSPECTOR_PASSWORD: z.string().min(8).optional(),
  DEMO_ADMIN_PASSWORD: z.string().min(8).optional(),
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

/** A value copied from .env.example must never reach production. */
const isPlaceholder = (value: string): boolean =>
  value.startsWith("change-me") || /^0+$/.test(value);

const checkedSchema = envSchema.superRefine((env, ctx) => {
  if (env.NODE_ENV !== "production") return;
  for (const key of ["JWT_SECRET", "ENCRYPTION_KEY", "SERVER_SECRET"] as const) {
    if (isPlaceholder(env[key])) {
      ctx.addIssue({ code: "custom", path: [key], message: `${key} is a placeholder` });
    }
  }
});

export type Env = z.infer<typeof envSchema>;

/** Validates raw environment variables once, at startup; fails fast with a clear message. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = checkedSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}
