import type { StyleSpecification } from "maplibre-gl";

/** Placeholder written into style.json by `pnpm map:fetch-style`. */
export const SPRITE_PLACEHOLDER = "__SPRITE__";

/** MapLibre needs an absolute sprite URL, so the local path is resolved against the page origin. */
export function withLocalSprite(style: StyleSpecification, origin: string): StyleSpecification {
  if ((style.sprite as string | undefined) !== SPRITE_PLACEHOLDER) return style;
  return { ...style, sprite: `${origin}/map/sprites/ofm` };
}

/** Loads the map style saved in the repository (public/map/style.json). */
export async function loadMapStyle(): Promise<StyleSpecification> {
  const response = await fetch("/map/style.json");
  if (!response.ok) throw new Error(`Map style not found (HTTP ${response.status})`);
  return withLocalSprite((await response.json()) as StyleSpecification, window.location.origin);
}
