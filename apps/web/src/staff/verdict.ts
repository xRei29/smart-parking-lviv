import { verdictBasics, type Verdict } from "@smart-parking/shared";

export interface VerdictView {
  /** A shape, so the verdict is not told by color alone. */
  icon: string;
  textKey: string;
  /** Classes for the colors of the verdict card. */
  tone: string;
}

/** What the inspector sees: color, icon and a word for each verdict. */
export function verdictView(verdict: Verdict): VerdictView {
  const basics = verdictBasics(verdict);
  switch (verdict) {
    case "PAID":
      return { ...basics, tone: "bg-success-bg text-success-text" };
    case "NOT_PAID":
      return { ...basics, tone: "bg-danger-bg text-danger-text" };
    case "NOT_REQUIRED":
      return { ...basics, tone: "bg-surface-muted text-ink border border-line" };
  }
}
