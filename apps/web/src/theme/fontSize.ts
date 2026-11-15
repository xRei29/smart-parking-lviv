// "Large text" mode: the whole interface is built in rem, so scaling the root size scales
// everything. The choice is saved on the device.
export type FontScale = "normal" | "large" | "xlarge";

export const FONT_STORAGE_KEY = "sp-font";
export const FONT_SCALES: FontScale[] = ["normal", "large", "xlarge"];

export function parseFontScale(value: unknown): FontScale {
  return value === "large" || value === "xlarge" ? value : "normal";
}

export function readFontScale(): FontScale {
  try {
    return parseFontScale(window.localStorage.getItem(FONT_STORAGE_KEY));
  } catch {
    return "normal";
  }
}

export function applyFontScale(scale: FontScale): void {
  document.documentElement.setAttribute("data-font", scale);
  try {
    if (scale === "normal") window.localStorage.removeItem(FONT_STORAGE_KEY);
    else window.localStorage.setItem(FONT_STORAGE_KEY, scale);
  } catch {
    // blocked storage: the choice lasts until the page is closed
  }
}
