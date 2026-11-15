import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import { App } from "./App";
import { MapProvider } from "./map/MapProvider";
import "./i18n";
import "./index.css";
import { applyFontScale, readFontScale } from "./theme/fontSize";
import { ThemeProvider } from "./theme/ThemeProvider";

const queryClient = new QueryClient();
applyFontScale(readFontScale());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <MapProvider>
            <App />
          </MapProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
