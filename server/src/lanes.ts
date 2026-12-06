/** Stage 49: a TODO run in parallel lanes. The Manager groups the items it is given (items that touch the same files or
 *  depend on each other share a lane, in order; at most 3 lanes; an item that changes sign-in, dependencies or
 *  project-wide config runs alone). The original work channel is lane 1; each other lane gets a work channel of its
 *  own, on a branch from the original's (open_lanes in appTool.ts). The grouping is the Manager's judgment (the rule is
 *  in its prompt, prompt.ts); the server only checks that the plan it hands over holds together. */

export const MAX_LANES = 3;

/** A grouping of a TODO's items into lanes. `items` is the TODO in its own order; each lane lists item numbers
 *  (1-based) in the order it runs them; lane 1 stays in the original channel. `alone`: the items that change sign-in,
 *  dependencies or project-wide config. */
export interface LanePlan { items: string[]; lanes: { items: number[] }[]; alone?: number[] }

/** What is wrong with a plan, in words the Manager can act on; empty when it holds together. */
export function checkLanePlan(plan: LanePlan): string[] {
  const problems: string[] = [];
  const count = plan.items.length;
  if (!count) return ['List the TODO items first.'];
  if (!plan.lanes.length) return ['Give at least one lane.'];
  if (plan.lanes.length > MAX_LANES) problems.push(`At most ${MAX_LANES} lanes: this plan has ${plan.lanes.length}. Put items that touch the same files or depend on each other in one lane.`);
  const laneOf = new Map<number, number>();
  plan.lanes.forEach((lane, i) => {
    const n = i + 1;
    if (!lane.items.length) { problems.push(`Lane ${n} has no items.`); return; }
    lane.items.forEach((item, j) => {
      if (!Number.isInteger(item) || item < 1 || item > count) { problems.push(`Lane ${n} names item ${item}, but the items are numbered 1 to ${count}.`); return; }
      const other = laneOf.get(item);
      if (other !== undefined) problems.push(other === n ? `Lane ${n} lists item ${item} twice.` : `Item ${item} is in lanes ${other} and ${n}: each item goes in one lane.`);
      else laneOf.set(item, n);
      const before = lane.items[j - 1];
      if (j > 0 && Number.isInteger(before) && before > item) problems.push(`Lane ${n} lists item ${before} before item ${item}: keep the TODO's order inside a lane.`);
    });
  });
  const missing = plan.items.map((_, i) => i + 1).filter((item) => !laneOf.has(item));
  if (missing.length) problems.push(`${missing.length === 1 ? `Item ${missing[0]} is` : `Items ${missing.join(', ')} are`} in no lane: every item goes in one.`);
  for (const item of plan.alone ?? []) {
    if (!Number.isInteger(item) || item < 1 || item > count) { problems.push(`"alone" names item ${item}, but the items are numbered 1 to ${count}.`); continue; }
    const n = laneOf.get(item);
    if (n !== undefined && plan.lanes[n - 1].items.length > 1) problems.push(`Item ${item} changes sign-in, dependencies or project-wide config, so it runs in a lane of its own (it shares lane ${n}).`);
  }
  return problems;
}

/** "2nd", "3rd": a lane channel is the original's name with its lane number (the original is lane 1). */
export function laneSuffix(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/** The items of one lane, numbered as in the TODO. */
export function laneItemLines(plan: LanePlan, lane: number): string[] {
  return plan.lanes[lane - 1].items.map((item) => `${item}. ${plan.items[item - 1]}${plan.alone?.includes(item) ? ' (runs alone)' : ''}`);
}
