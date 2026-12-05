// How a fine grows with repeated violations: the steps of the ladder and their labels.
import type { Escalation } from "./types";

export interface LadderStep {
  amount: number;
  /** Index (from 0) of the first violation this amount applies to. */
  first: number;
}

/** The distinct price steps of the ladder: [400, 400, 600, 800, 1000] -> 400, 600, 800, 1000. */
export function ladderSteps(steps: number[]): LadderStep[] {
  const result: LadderStep[] = [];
  steps.forEach((amount, index) => {
    if (result[result.length - 1]?.amount !== amount) result.push({ amount, first: index });
  });
  return result;
}

/** The step the NEXT fine falls on (an index into `ladderSteps`). */
export function currentLadderStep(escalation: Escalation): number {
  const steps = ladderSteps(escalation.steps);
  const nextIndex = Math.min(escalation.priorCount, escalation.steps.length - 1);
  return steps.reduce((best, step, i) => (step.first <= nextIndex ? i : best), 0);
}

/** The label under a step: "1-ше", "2–3-тє", "від 5-го" (key and its parameters). */
export function ladderStepLabel(
  steps: LadderStep[],
  i: number,
): { key: string; params: Record<string, number> } {
  const step = steps[i]!;
  const next = steps[i + 1];
  if (!next) return { key: "fines.stepFrom", params: { n: step.first + 1 } };
  if (step.first + 1 === next.first) return { key: "fines.stepOne", params: { n: step.first + 1 } };
  return { key: "fines.stepRange", params: { from: step.first + 1, to: next.first } };
}
