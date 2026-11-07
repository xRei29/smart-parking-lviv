import {
  evaluatePlan,
  type DriveFn,
  type FeeFn,
  type PlanChoice,
  type PlanningInput,
} from "@smart-parking/domain";

export interface Evaluated {
  /** False when the plan cannot be priced (an unreachable stop, or longer than the maximum stay). */
  feasible: boolean;
  /** The one common cost: sum of group costs + v * (driving + repark), UAH. */
  totalCost: number;
  feeUah: number;
  walkMin: number;
  driveMin: number;
  /** Number of parkings (groups). */
  k: number;
  /** The longest walk from a parking to one of its stops, minutes. */
  maxWalkToStopMin: number;
  /** The longest walk between two neighbouring stops of one parking, minutes. */
  maxLegMin: number;
  /** True when some walk is longer than the limit. B1 and B2 know nothing of it. */
  violatesMaxWalk: boolean;
}

export const INFEASIBLE: Evaluated = {
  feasible: false,
  totalCost: NaN,
  feeUah: NaN,
  walkMin: NaN,
  driveMin: NaN,
  k: 0,
  maxWalkToStopMin: NaN,
  maxLegMin: NaN,
  violatesMaxWalk: false,
};

/**
 * Prices a plan with the same function for every algorithm (PLAN section 12). The walking limit
 * is NOT enforced here: a baseline that ignores it gets priced anyway, and the violation is
 * reported as a separate metric.
 */
export function evaluateChoices(
  input: PlanningInput,
  choices: PlanChoice[],
  arrivalAt: Date,
  drive: DriveFn,
  maxWalkLimitMin: number,
  fee?: FeeFn,
): Evaluated {
  const plan = evaluatePlan({ ...input, maxWalkMin: Infinity }, choices, arrivalAt, drive, fee);
  if (!plan) return INFEASIBLE;
  const maxWalkToStopMin = Math.max(...plan.groups.map((g) => g.maxWalkToStopMin));
  const maxLegMin = Math.max(...plan.groups.map((g) => g.maxLegMin));
  return {
    feasible: true,
    totalCost: plan.totalCostUah,
    feeUah: plan.feeUah,
    walkMin: plan.walkMinTotal,
    driveMin: plan.driveMinTotal,
    k: plan.groups.length,
    maxWalkToStopMin,
    maxLegMin,
    violatesMaxWalk: Math.max(maxWalkToStopMin, maxLegMin) > maxWalkLimitMin,
  };
}
