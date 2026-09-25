import type { ConversationWithMembers } from 'shared';
import { queueSummary } from '../format.ts';
import { useStore, workingAgentIds } from '../store.ts';

/** Above the composer: who is running and what waits after them, e.g. "Running: Builder · Next: Reviewer, then Tester".
 *  In a DM it only shows when something is queued (the typing indicator already says who is running). */
export default function QueueStrip({ conv }: { conv: ConversationWithMembers }) {
  const liveTurns = useStore((s) => s.liveTurns);
  const waves = useStore((s) => s.queues[conv.id]) ?? [];
  const conversations = useStore((s) => s.conversations);
  // A queued agent is normally a member; look wider for one added a moment ago.
  const nameOf = (id: string) => (conv.members.find((a) => a.id === id) ?? conversations.flatMap((c) => c.members).find((a) => a.id === id))?.name ?? 'Agent';
  const running = workingAgentIds(liveTurns, conv.id).map(nameOf);
  const summary = queueSummary(running, waves.map((w) => w.map(nameOf)));
  if (!summary || (conv.kind === 'direct' && !waves.length)) return null;
  const label = [summary.running && `Running: ${summary.running}`, summary.next && `Next: ${summary.next}`].filter(Boolean).join(' · ');
  return (
    <div className="queue-strip" role="status" aria-label={label} title={label}>
      <span className="truncate" aria-hidden>
        {summary.running && <>Running: <b>{summary.running}</b></>}
        {summary.running && summary.next && ' · '}
        {summary.next && <>Next: <b>{summary.next}</b></>}
      </span>
    </div>
  );
}
