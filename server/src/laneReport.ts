import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import type { LaneRunPlan, LaneState } from './lanes.ts';

/** "$0.42"; a cent or less keeps 4 decimals, so a cheap run doesn't read as free. */
export function money(usd: number): string {
  return usd > 0 && usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`;
}

/** Codex reports tokens, not dollars: its part of a run's cost is worked out from its prices. */
export const estimateNote = (usd: number) => (usd > 0 ? ` ${money(usd)} of it is an estimate, for Codex.` : '');

/** Stage 49: the one report of a lane run, written for the user in the original channel: which items are done, which
 *  are open and why, which lane branches merged into the original's or were skipped, and what all the lanes cost
 *  together (each lane is its own channel with its own spend, so running in lanes multiplies it). */
export async function buildLaneReport(db: Db, originalId: string, userName: string): Promise<string | null> {
  const original = await db.getConversation(originalId);
  const plan = (await db.getLaneData(originalId)).plan as LaneRunPlan | null;
  if (!original || !plan) return null;
  const lanes = await Promise.all(plan.laneIds.map(async (id) => ({
    conv: await db.getConversation(id),
    state: (await db.getLaneData(id)).state as LaneState | null,
    cost: await db.spend([id]),
  })));
  const title = (i: number) => lanes[i].conv?.title ?? 'a deleted channel';
  const item = (n: number) => `${n}. ${plan.items[n - 1]}`;
  const done: string[] = [];
  const open: string[] = [];
  lanes.forEach((l, i) => {
    for (const n of plan.lanes[i].items) {
      const r = l.state?.items.find((x) => x.n === n);
      if (r?.done) done.push(`- ${item(n)} (lane ${i + 1})`);
      else open.push(`- ${item(n)} (lane ${i + 1}, #${title(i)}): ${r?.issues || 'no report'}`);
    }
  });
  const merged: string[] = [];
  const skipped: string[] = [];
  for (const m of plan.merges) {
    const i = plan.laneIds.indexOf(m.laneId);
    const branch = lanes[i]?.conv?.branch;
    const name = `lane ${i + 1} (#${title(i)}${branch ? `, \`${branch}\`` : ''})`;
    const why = m.note.split('\n')[0].replace(/[:.]$/, '');
    const rounds = m.conflictRounds ? ` after ${m.conflictRounds} conflict round${m.conflictRounds > 1 ? 's' : ''}` : '';
    if (m.result === 'merged') merged.push(`- ${name}${rounds}: ${why}`);
    else skipped.push(`- ${name}: ${why}`);
  }
  const all = (l: { cost: { costUsd: number; estimatedUsd: number } }) => l.cost.costUsd + l.cost.estimatedUsd;
  const total = lanes.reduce((sum, l) => sum + all(l), 0);
  const costs = lanes.map((l, i) => `lane ${i + 1} ${money(all(l))}`).join(', ');
  const estimated = estimateNote(lanes.reduce((sum, l) => sum + l.cost.estimatedUsd, 0));
  return [
    `@${userName} The ${lanes.length} lanes of #${original.title} have finished.`,
    '',
    `**Done (${done.length} of ${plan.items.length})**`,
    ...(done.length ? done : ['- nothing']),
    ...(open.length ? ['', `**Open (${open.length})**`, ...open] : []),
    '',
    `**Lane branches** (lane 1 is \`${original.branch}\`, which the others merge into)`,
    ...(merged.length ? [`Merged into \`${original.branch}\`:`, ...merged] : [`Nothing was merged into \`${original.branch}\`.`]),
    ...(skipped.length ? ['Skipped:', ...skipped] : []),
    '',
    `**Cost**: ${money(total)} for all ${lanes.length} lanes together (${costs}). Each lane spends on its own, so this is the run's whole cost.${estimated}`,
    '',
    `Nothing was pushed. Review \`${original.branch}\` and push it when you're happy.`,
  ].join('\n');
}

/** Posts the report in the original channel as the Manager (it @mentions the user, so it lands in Activity). */
export async function postLaneReport(d: { db: Db; bus: EventBus; userName: () => string }, originalId: string): Promise<void> {
  const text = await buildLaneReport(d.db, originalId, d.userName());
  if (!text) return;
  const admin = d.db.admin();
  const message = await d.db.insertMessage(admin
    ? { conversationId: originalId, sender: 'agent', agentId: admin.id, kind: 'chat', text }
    : { conversationId: originalId, sender: 'system', text });
  d.bus.emit({ type: 'message.created', message });
}
