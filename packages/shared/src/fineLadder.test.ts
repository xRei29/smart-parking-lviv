import { describe, expect, it } from "vitest";
import { currentLadderStep, ladderStepLabel, ladderSteps } from "./fineLadder";
import type { Escalation } from "./types";

const escalation = (priorCount: number): Escalation =>
  ({ steps: [400, 400, 600, 800, 1000], priorCount, nextAmountUah: 0, resetsAt: null }) as never;

describe("fine ladder", () => {
  it("merges repeated amounts into one step", () => {
    expect(ladderSteps([400, 400, 600, 800, 1000])).toEqual([
      { amount: 400, first: 0 },
      { amount: 600, first: 2 },
      { amount: 800, first: 3 },
      { amount: 1000, first: 4 },
    ]);
  });

  it("points at the step of the next fine", () => {
    expect(currentLadderStep(escalation(0))).toBe(0);
    expect(currentLadderStep(escalation(1))).toBe(0);
    expect(currentLadderStep(escalation(2))).toBe(1);
    expect(currentLadderStep(escalation(9))).toBe(3);
  });

  it("labels a range, a single violation and the last step", () => {
    const steps = ladderSteps([400, 400, 600, 800, 1000]);
    expect(ladderStepLabel(steps, 0)).toEqual({
      key: "fines.stepRange",
      params: { from: 1, to: 2 },
    });
    expect(ladderStepLabel(steps, 1)).toEqual({ key: "fines.stepOne", params: { n: 3 } });
    expect(ladderStepLabel(steps, 3)).toEqual({ key: "fines.stepFrom", params: { n: 5 } });
  });
});
