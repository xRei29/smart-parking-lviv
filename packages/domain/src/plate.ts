// License plate normalization: the same plate typed in Latin or Cyrillic gives the same key.

/** Cyrillic letters that look like Latin ones; Ukrainian plates only use these (plus Latin). */
const LOOKALIKES: Record<string, string> = {
  А: "A",
  В: "B",
  Е: "E",
  І: "I",
  К: "K",
  М: "M",
  Н: "H",
  О: "O",
  Р: "P",
  С: "C",
  Т: "T",
  Х: "X",
  У: "Y",
};

/** "ка 1234 вм" -> "KA1234BM": upper case, Latin look-alikes, no spaces or dashes. */
export function normalizePlate(input: string): string {
  return [...input.toUpperCase().replace(/[\s\-.]/g, "")].map((c) => LOOKALIKES[c] ?? c).join("");
}

/** 4 to 10 Latin letters or digits after normalization (covers standard, diplomatic, custom plates). */
export function isValidPlate(input: string): boolean {
  return /^[A-Z0-9]{4,10}$/.test(normalizePlate(input));
}
