import { useColorScheme } from "react-native";

// The same graphite + gold (dark) and warm paper + amber (light) as the site.
const light = {
  bg: "#f5f1ea",
  surface: "#fffdf9",
  muted: "#faf6ef",
  text: "#1c1812",
  textMuted: "#5f574a",
  border: "#e6dfd1",
  accent: "#8f5f0a",
  accentSoft: "#f3e3bf",
  accentInk: "#fffdf9",
  dangerBg: "#fee2e2",
  dangerText: "#7f1d1d",
  successBg: "#dcfce7",
  successText: "#14532d",
};
const dark: typeof light = {
  bg: "#0d0e11",
  surface: "#15171b",
  muted: "#1c1f25",
  text: "#f3efe7",
  textMuted: "#a49f94",
  border: "#24272e",
  accent: "#e3b05b",
  accentSoft: "#3a2c12",
  accentInk: "#17120a",
  dangerBg: "#450a0a",
  dangerText: "#fecaca",
  successBg: "#052e16",
  successText: "#bbf7d0",
};

export type Colors = typeof light & { dark: boolean };

const LIGHT: Colors = { ...light, dark: false };
const DARK: Colors = { ...dark, dark: true };

export function useColors(): Colors {
  return useColorScheme() === "dark" ? DARK : LIGHT;
}
