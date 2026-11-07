import type { Verdict } from "./staffApi";

export interface VerdictView {
  /** A shape, so the verdict is not told by color alone. */
  icon: string;
  textKey: string;
  /** Classes for the colors of the verdict card. */
  tone: string;
}

/** What the inspector sees: color, icon and a word for each verdict. */
export function verdictView(verdict: Verdict): VerdictView {
  switch (verdict) {
    case "PAID":
      return { icon: "✓", textKey: "inspector.paid", tone: "bg-success-bg text-success-text" };
    case "NOT_PAID":
      return { icon: "✕", textKey: "inspector.notPaid", tone: "bg-danger-bg text-danger-text" };
    case "NOT_REQUIRED":
      return {
        icon: "○",
        textKey: "inspector.notRequired",
        tone: "bg-surface-muted text-ink border border-line",
      };
  }
}
