import { Button } from './ui/Controls.tsx';
import type { ConversationWithMembers } from 'shared';
import { queueSummary } from '../format.ts';
import { useStore, workingAgentIds } from '../store.ts';

/** Above the composer: who is running and what waits after them, e.g. "Running: Builder · Next: Reviewer, then Tester"
 *  ("Speaking: ..." in Discuss mode).
 *  In a DM it only shows when something is queued (the typing indicator already says who is running). */
export default function QueueStrip({ conv }: { conv: ConversationWithMembers }) {
  const liveTurns = useStore((s) => s.liveTurns);
  const waves = useStore((s) => s.queues[conv.id]) ?? [];
  const conversations = useStore((s) => s.conversations);
  // A queued agent is normally a member; look wider for one added a moment ago.
  const nameOf = (id: string) => (conv.members.find((a) => a.id === id) ?? conversations.flatMap((c) => c.members).find((a) => a.id === id))?.name ?? 'Agent';
  const stopAgent = useStore((s) => s.stopAgent);
  const runningIds = workingAgentIds(liveTurns, conv.id);
  const summary = queueSummary(runningIds.map(nameOf), waves.map((w) => w.map(nameOf)));
  if (!summary || (conv.kind === 'direct' && !waves.length)) return null;
  const doing = conv.mode === 'discuss' ? 'Speaking' : 'Running';
  const label = [summary.running && `${doing}: ${summary.running}`, summary.next && `Next: ${summary.next}`].filter(Boolean).join(' · ');
  // In a channel each name gets a × that stops just that agent (the header's Stop stops everything). A DM has one agent.
  const canStop = conv.kind === 'group';
  const Name = ({ id }: { id: string }) => (
    <span className="queue-name">
      <b>{nameOf(id)}</b>
      {canStop && (
        <Button appearance="plain" type="button" className="queue-stop" onClick={() => void stopAgent(id, conv.id)}
          aria-label={`Stop ${nameOf(id)}`} data-tip={id === conv.orchestratorId ? `Stop ${nameOf(id)}: it runs this round, so everything here stops` : `Stop ${nameOf(id)} only; the others keep working`}>
          ×
        </Button>
      )}
    </span>
  );
  const list = (ids: string[], sep: string) => ids.map((id, i) => <span key={id}>{i > 0 && sep}<Name id={id} /></span>);
  return (
    <div className="queue-strip" role="status" aria-label={label} data-tip={label}>
      <span className="queue-names">
        {runningIds.length > 0 && <>{doing}: {list(runningIds, ', ')}</>}
        {runningIds.length > 0 && waves.length > 0 && ' · '}
        {waves.length > 0 && <>Next: {waves.map((w, i) => <span key={i}>{i > 0 && ', then '}{list(w, ' & ')}</span>)}</>}
      </span>
    </div>
  );
}
