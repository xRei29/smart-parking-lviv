// Time texts for the session screens. Everything is shown in Lviv time, whatever the device zone.
const TIME_ZONE = "Europe/Kyiv";

/** 3_725_000 ms -> "01:02:05" (a running parking timer). Negative values show as zero. */
export function formatClock(elapsedMs: number): string {
  const total = Math.max(0, Math.floor(elapsedMs / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** "2026-06-10T14:50:00Z" -> "10.06.2026 17:50" in Lviv time. */
export function formatDateTime(iso: string): string {
  const parts = new Intl.DateTimeFormat("uk-UA", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")}.${get("month")}.${get("year")} ${get("hour")}:${get("minute")}`;
}

/** "2026-06-10T14:50:00Z" -> "17:50" in Lviv time. */
export function formatTime(iso: string): string {
  return formatDateTime(iso).slice(11);
}
