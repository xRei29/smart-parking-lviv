import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // Ports come from the single root .env file.
  const env = loadEnv(mode, "../..", "");
  const apiPort = env.API_PORT ?? "3000";

  return {
    plugins: [react(), tailwindcss()],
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
