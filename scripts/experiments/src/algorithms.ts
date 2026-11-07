// The four algorithms of PLAN section 7.5. Each returns a plan as a list of (group, parking)
// choices; the experiment then prices every plan with ONE common function (evaluate.ts).
import {
  choosePlans,
  haversineM,
  rankGroup,
  type DriveFn,
  type FeeFn,
  type PlanChoice,
  type PlanningInput,
  type RankedIntervals,
} from "@smart-parking/domain";

export type AlgoId = "B1" | "B2" | "B3" | "B4" | "B4c";

export const ALGORITHMS: { id: AlgoId; name: string }[] = [
  { id: "B1", name: "Найближче до центроїда" },
  { id: "B2", name: "Найдешевша зона поруч" },
  { id: "B3", name: "Функція вартості, одна парковка" },
  { id: "B4", name: "Повний алгоритм (групи, DP, спершу одна парковка)" },
  // A reference, not one of PLAN 7.5: the same algorithm that compares plans by cost alone,
  // so the report can show what the rule "one parking first" costs the driver.
  { id: "B4c", name: "Еталон: те саме, але лише за вартістю (без правила «одна парковка»)" },
];

/** B2 looks for parking this close to the centroid of the stops, metres. */
export const B2_RADIUS_M = 500;

export interface Outcome {
  /** Null when the algorithm found nothing (for B3 and B4: no parking within the walking limit). */
  choices: PlanChoice[] | null;
}

function centroid(input: PlanningInput): { lat: number; lng: number } {
  const n = input.stops.length;
  return {
    lat: input.stops.reduce((sum, s) => sum + s.lat, 0) / n,
    lng: input.stops.reduce((sum, s) => sum + s.lng, 0) / n,
  };
}

const allStops = (input: PlanningInput): number[] => input.stops.map((_, i) => i);

function nearestToCentroid(input: PlanningInput, indices: readonly number[]): number {
  const c = centroid(input);
  let best = indices[0]!;
  let bestDistance = Infinity;
  for (const index of indices) {
    const d = haversineM(c, input.candidates[index]!);
    if (d < bestDistance || (d === bestDistance && index < best)) {
      best = index;
      bestDistance = d;
    }
  }
  return best;
}

/** B1: the candidate nearest to the centroid of the stops (straight line). One parking. */
export function runB1(input: PlanningInput): Outcome {
  if (input.candidates.length === 0) return { choices: null };
  const index = nearestToCentroid(
    input,
    input.candidates.map((_, i) => i),
  );
  return { choices: [{ group: allStops(input), candidateIndex: index }] };
}

/**
 * B2: the cheapest tariff zone within 500 m of the centroid (free parking counts as the cheapest);
 * among equally cheap places the one nearest to the centroid. If nothing is that close, it falls
 * back to the nearest candidate. One parking.
 */
export function runB2(input: PlanningInput, radiusM = B2_RADIUS_M): Outcome {
  if (input.candidates.length === 0) return { choices: null };
  const c = centroid(input);
  const near = input.candidates
    .map((candidate, index) => ({ index, d: haversineM(c, candidate) }))
    .filter((x) => x.d <= radiusM);
  if (near.length === 0) {
    const index = nearestToCentroid(
      input,
      input.candidates.map((_, i) => i),
    );
    return { choices: [{ group: allStops(input), candidateIndex: index }] };
  }
  const rate = (index: number) => input.candidates[index]!.tariff?.rateUahPerHour ?? 0;
  near.sort((a, b) => rate(a.index) - rate(b.index) || a.d - b.d || a.index - b.index);
  return { choices: [{ group: allStops(input), candidateIndex: near[0]!.index }] };
}

/** B3: our cost function, but always one parking (k = 1). */
export function runB3(input: PlanningInput, arrivalAt: Date, fee?: FeeFn): Outcome {
  const best = rankGroup(input, allStops(input), arrivalAt, 1, fee).ranked[0];
  return {
    choices: best ? [{ group: allStops(input), candidateIndex: best.candidateIndex }] : null,
  };
}

/**
 * B4: the full algorithm. `values` and `rankingsByValue` are what the production planner builds
 * (the presets and the user's value); the `balanced` plan is the one for the user's value.
 */
export function runB4(
  input: PlanningInput,
  arrivalAt: Date,
  values: readonly number[],
  rankingsByValue: RankedIntervals[],
  drive: DriveFn,
  fee?: FeeFn,
): Outcome {
  const plans = choosePlans(input, values, rankingsByValue, arrivalAt, drive, fee);
  const balanced = plans.find((p) => p.label === "balanced");
  return { choices: balanced ? balanced.plan.choices : null };
}

/**
 * B4c (reference): the full algorithm WITHOUT the rule "one parking first": plans are compared by
 * cost alone, as before. The walking limit still applies to every leg. The difference between
 * B4 and B4c is the price of convenience.
 */
export function runB4c(
  input: PlanningInput,
  arrivalAt: Date,
  values: readonly number[],
  rankingsByValue: RankedIntervals[],
  drive: DriveFn,
  fee?: FeeFn,
): Outcome {
  const costOnly: PlanningInput = {
    ...input,
    config: { ...input.config, preferFewerParkings: false },
  };
  return runB4(costOnly, arrivalAt, values, rankingsByValue, drive, fee);
}
