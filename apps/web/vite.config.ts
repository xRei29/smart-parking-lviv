import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // Ports come from the single root .env file.
  const env = loadEnv(mode, "../..", "");
  const apiPort = env.API_PORT ?? "3000";

  return {
    plugins: [react(), tailwindcss()],
    // MapLibre 6 starts its own web worker; Vite must not pre-bundle it, or the worker URL breaks.
    optimizeDeps: { exclude: ["maplibre-gl"] },
    server: {
      port: Number(env.WEB_PORT ?? 5173),
      strictPort: true,
      // The browser calls /api/*, Vite forwards it to the API without the /api prefix.
      proxy: {
        "/api": {
          target: `http://localhost:${apiPort}`,
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
      },
    },
  };
});
