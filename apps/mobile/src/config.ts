/** Server address without a trailing slash; the emulator reaches the PC through `adb reverse tcp:3000 tcp:3000`. */
export function apiBaseUrl(value: string | undefined = process.env.EXPO_PUBLIC_API_URL): string {
  return (value?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}
