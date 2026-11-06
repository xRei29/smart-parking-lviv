/** One paid time window: ISO weekdays (1 = Monday ... 7 = Sunday) and local clock times. */
export interface PaidWindow {
  days: number[];
  /** "HH:MM", local Europe/Kyiv time. */
  from: string;
  to: string;
}

const DAY_NUMBERS: Record<string, number> = { пн: 1, вт: 2, ср: 3, чт: 4, пт: 5, сб: 6, нд: 7 };

function dayNumber(token: string): number {
  const day = DAY_NUMBERS[token.toLowerCase().replace(/\./g, "")];
  if (day === undefined) throw new Error(`Unknown weekday: "${token}"`);
  return day;
}

/**
 * Parses a human schedule as used by the city parking site into a paid window.
 * Supported: "Щоденно 08:00–20:00", "Пн.–пт. 08:00–20:00", "Пт.–нд. 08:00–20:00".
 * A range may wrap over the end of the week ("Сб.–пн.").
 */
export function parseSchedule(text: string): PaidWindow {
  const match =
    /^\s*(щоденно|[а-яіїєґ]{2}\.?\s*[–-]\s*[а-яіїєґ]{2}\.?)\s+(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})\s*$/i.exec(
      text,
    );
  if (!match) throw new Error(`Cannot parse schedule: "${text}"`);

  const [, daysPart, h1, m1, h2, m2] = match as unknown as string[];
  let days: number[];
  if (daysPart!.toLowerCase() === "щоденно") {
    days = [1, 2, 3, 4, 5, 6, 7];
  } else {
    const [first, last] = daysPart!.split(/[–-]/).map((part) => dayNumber(part.trim()));
    days = [];
    for (let d = first!; ; d = (d % 7) + 1) {
      days.push(d);
      if (d === last) break;
    }
  }

  const pad = (value: string): string => value.padStart(2, "0");
  return { days, from: `${pad(h1!)}:${m1}`, to: `${pad(h2!)}:${m2}` };
}
