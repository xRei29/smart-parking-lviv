import type { StyleSpecification } from "maplibre-gl";
import type { ResolvedTheme } from "../theme/theme";

/** Placeholder written into the style files by `pnpm map:fetch-style`. */
export const SPRITE_PLACEHOLDER = "__SPRITE__";

/**
 * The base map of each theme (files in public/map, saved by `pnpm map:fetch-style`). For the dark
 * theme "fiord" (a slate blue) was chosen over the almost black "dark": streets, buildings and
 * labels stay readable and the colored parking lines stand out.
 */
export const STYLE_FILES: Record<ResolvedTheme, string> = {
  light: "/map/style.json",
  dark: "/map/style-fiord.json",
};

/** MapLibre needs an absolute sprite URL, so the local path is resolved against the page origin. */
export function withLocalSprite(style: StyleSpecification, origin: string): StyleSpecification {
  if ((style.sprite as string | undefined) !== SPRITE_PLACEHOLDER) return style;
  return { ...style, sprite: `${origin}/map/sprites/ofm` };
}

/** Loads the map style of a theme saved in the repository (public/map). */
export async function loadMapStyle(theme: ResolvedTheme = "light"): Promise<StyleSpecification> {
  const response = await fetch(STYLE_FILES[theme]);
  if (!response.ok) throw new Error(`Map style not found (HTTP ${response.status})`);
  return withLocalSprite((await response.json()) as StyleSpecification, window.location.origin);
}
