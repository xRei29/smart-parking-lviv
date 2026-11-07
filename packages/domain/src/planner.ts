// Multi-parking planner (PLAN.md §7.3 steps 3-5): splits the stops into groups of consecutive stops,
// gives each group its best parkings and joins them with dynamic programming.
import {
  DEFAULT_OPTIMIZER_CONFIG,
  evaluateGroup,
  feeWithHolidays,
  memoizedFee,
  rankGroup,
  type Evaluation,
  type FeeFn,
  type PlanningInput,
} from "./optimizer.js";

/** Driving minutes between two candidates, by their indices in `PlanningInput.candidates`. */
export type DriveFn = (fromCandidate: number, toCandidate: number) => number;

/** Best parkings for every interval of consecutive stops, keyed "first-last" (inclusive). */
export type RankedIntervals = Map<string, Evaluation[]>;

const intervalKey = (first: number, last: number): string => `${first}-${last}`;
const range = (first: number, last: number): number[] =>
  Array.from({ length: last - first + 1 }, (_, i) => first + i);

/**
 * Step 3: for every interval [i..j] the top-K parkings. A group's start time is not known yet
 * (it depends on the other groups), so it is guessed: arrival + the stay at the earlier stops
 * + one transfer.
 */
export function rankAllGroups(
  input: PlanningInput,
  arrivalAt: Date,
  topK = 5,
  fee: FeeFn = memoizedFee(feeWithHolidays(input.holidays)).fee,
): RankedIntervals {
  const config = { ...DEFAULT_OPTIMIZER_CONFIG, ...input.config };
  const ranked: RankedIntervals = new Map();
  let dwellBefore = 0;
  for (let first = 0; first < input.stops.length; first++) {
    const guessMin = config.stayFactor * dwellBefore + (first > 0 ? config.transferEstimateMin : 0);
    const startsAt = new Date(arrivalAt.getTime() + guessMin * 60_000);
    for (let last = first; last < input.stops.length; last++) {
      const result = rankGroup(input, range(first, last), startsAt, topK, fee);
      ranked.set(intervalKey(first, last), result.ranked);
    }
    dwellBefore += input.stops[first]!.dwellMin;
  }
  return ranked;
}

/** Candidate indices that appear in any ranking: only these need a driving-time matrix. */
export function collectCandidateIndices(rankings: RankedIntervals[]): number[] {
  const indices = new Set<number>();
  for (const ranking of rankings)
    for (const list of ranking.values()) for (const e of list) indices.add(e.candidateIndex);
  return [...indices].sort((a, b) => a - b);
}

export interface PlanChoice {
  group: number[];
  candidateIndex: number;
}

interface State {
  /** Number of parkings (groups) so far. */
  groups: number;
  total: number;
  choice: PlanChoice;
  prev: State | null;
}

/**
 * Step 4: covers all stops with consecutive groups (dynamic programming).
 *
 * With `preferFewerParkings` (the default) the winner has the fewest parkings, and among those the
 * lowest cost: states are compared as the pair (groups, cost). Both parts only grow when a group
 * is added, so the best way to a state is made of best ways to the earlier states, and the
 * programming stays exact. Without the option only the cost counts.
 */
export function assemblePlan(
  input: PlanningInput,
  ranked: RankedIntervals,
  drive: DriveFn,
): PlanChoice[] | null {
  const config = { ...DEFAULT_OPTIMIZER_CONFIG, ...input.config };
  const n = input.stops.length;
  // best[k] = cheapest state per last parking after covering the first k stops
  const best: Map<number, State>[] = Array.from({ length: n + 1 }, () => new Map());

  for (let end = 1; end <= n; end++) {
    for (let first = 0; first < end; first++) {
      const group = range(first, end - 1);
      for (const evaluation of ranked.get(intervalKey(first, end - 1)) ?? []) {
        const candidate = evaluation.candidateIndex;
        const consider = (total: number, prev: State | null) => {
          const state: State = {
            groups: (prev?.groups ?? 0) + 1,
            total,
            choice: { group, candidateIndex: candidate },
            prev,
          };
          const known = best[end]!.get(candidate);
          if (!known || isBetter(state, known, config.preferFewerParkings)) {
            best[end]!.set(candidate, state);
          }
        };
        if (first === 0) {
          consider(evaluation.costUah, null);
          continue;
        }
        for (const prev of best[first]!.values()) {
          const driveMin = drive(prev.choice.candidateIndex, candidate);
          if (!Number.isFinite(driveMin)) continue;
          consider(
            prev.total + evaluation.costUah + input.valuePerMin * (driveMin + config.reparkMin),
            prev,
          );
        }
      }
    }
  }

  let winner: State | undefined;
  for (const state of best[n]!.values()) {
    if (!winner || isBetter(state, winner, config.preferFewerParkings)) winner = state;
  }
  if (!winner) return null;

  const choices: PlanChoice[] = [];
  for (let state: State | null = winner; state; state = state.prev) choices.unshift(state.choice);
  return choices;
}

/** True when plan state `a` is better than `b`: fewer parkings first (if asked), then cheaper. */
function isBetter(a: State, b: State, preferFewerParkings: boolean): boolean {
  if (preferFewerParkings && a.groups !== b.groups) return a.groups < b.groups;
  return a.total < b.total;
}

export interface EvaluatedPlan {
  choices: PlanChoice[];
  groups: Evaluation[];
  /** Driving minutes between consecutive parkings (length = groups - 1). */
  driveMin: number[];
  feeUah: number;
  walkMinTotal: number;
  driveMinTotal: number;
  /** Sum of group costs + v * (driving + repark) at the request's `valuePerMin`. */
  totalCostUah: number;
}

/**
 * Step 6: the exact cost of a plan along its real timeline: a group starts when the previous one
 * ended, plus the drive and the repark time. This is the one common yardstick for all plans.
 */
export function evaluatePlan(
  input: PlanningInput,
  choices: PlanChoice[],
  arrivalAt: Date,
  drive: DriveFn,
  fee: FeeFn = memoizedFee(feeWithHolidays(input.holidays)).fee,
): EvaluatedPlan | null {
  const config = { ...DEFAULT_OPTIMIZER_CONFIG, ...input.config };
  const groups: Evaluation[] = [];
  const driveMin: number[] = [];
  let startMs = arrivalAt.getTime();

  for (const [index, choice] of choices.entries()) {
    if (index > 0) {
      const d = drive(choices[index - 1]!.candidateIndex, choice.candidateIndex);
      if (!Number.isFinite(d)) return null;
      driveMin.push(d);
      startMs += (d + config.reparkMin) * 60_000;
    }
    const result = evaluateGroup(
      input,
      choice.candidateIndex,
      choice.group,
      new Date(startMs),
      fee,
    );
    if (!result.ok) return null;
    groups.push(result.evaluation);
    startMs += result.evaluation.stayMin * 60_000;
  }

  const driveMinTotal = driveMin.reduce((sum, d) => sum + d, 0);
  const groupCosts = groups.reduce((sum, g) => sum + g.costUah, 0);
  return {
    choices,
    groups,
    driveMin,
    feeUah: groups.reduce((sum, g) => sum + g.feeUah, 0),
    walkMinTotal: groups.reduce((sum, g) => sum + g.walkMin, 0),
    driveMinTotal,
    totalCostUah:
      groupCosts + input.valuePerMin * (driveMinTotal + config.reparkMin * driveMin.length),
  };
}

export type PlanLabel = "economy" | "balanced" | "closest";

export interface LabeledPlan {
  label: PlanLabel;
  plan: EvaluatedPlan;
}

/** Presets of the value of one minute, UAH (PLAN §7.1). */
export const VALUE_PRESETS = [0.5, 1.5, 4] as const;

const signature = (input: PlanningInput, plan: PlanChoice[]): string =>
  plan.map((c) => `${c.group.join(",")}@${input.candidates[c.candidateIndex]!.siteId}`).join("|");

/**
 * Step 5: builds a plan for each preset value of time and for the user's own one, removes
 * duplicates and labels up to three: `balanced` (optimal for the user's value), `economy`
 * (the lowest fee) and `closest` (the least walking). A label is given only if that plan is
 * strictly better than `balanced` on its own axis.
 *
 * Every plan has the fewest parkings possible (see `assemblePlan`), so the labels compare plans
 * with the same number of parkings. The minimum does not depend on `v`: only walking limits
 * decide it.
 *
 * `rankingsByValue[i]` must be a `rankAllGroups` result made with `valuePerMin = values[i]`.
 * One of `values` must equal `input.valuePerMin` (the user's value).
 */
export function choosePlans(
  input: PlanningInput,
  values: readonly number[],
  rankingsByValue: RankedIntervals[],
  arrivalAt: Date,
  drive: DriveFn,
  fee: FeeFn = memoizedFee(feeWithHolidays(input.holidays)).fee,
): LabeledPlan[] {
  const unique = new Map<string, EvaluatedPlan>();
  let main: EvaluatedPlan | null = null;

  values.forEach((value, index) => {
    const choices = assemblePlan({ ...input, valuePerMin: value }, rankingsByValue[index]!, drive);
    if (!choices) return;
    // Every plan is measured with the USER's value of time.
    const evaluated = evaluatePlan(input, choices, arrivalAt, drive, fee);
    if (!evaluated) return;
    const key = signature(input, choices);
    if (!unique.has(key)) unique.set(key, evaluated);
    if (value === input.valuePerMin) main = unique.get(key)!;
  });
  const balanced = main as EvaluatedPlan | null;
  if (!balanced) return [];

  const others = [...unique.values()].filter((p) => p !== balanced);
  const by = (metric: (p: EvaluatedPlan) => number) => (a: EvaluatedPlan, b: EvaluatedPlan) =>
    metric(a) - metric(b) || a.totalCostUah - b.totalCostUah;

  const result: LabeledPlan[] = [];
  const economy = others.filter((p) => p.feeUah < balanced.feeUah).sort(by((p) => p.feeUah))[0];
  if (economy) result.push({ label: "economy", plan: economy });
  result.push({ label: "balanced", plan: balanced });
  const closest = others
    .filter((p) => p !== economy && p.walkMinTotal < balanced.walkMinTotal)
    .sort(by((p) => p.walkMinTotal))[0];
  if (closest) result.push({ label: "closest", plan: closest });
  return result;
}
