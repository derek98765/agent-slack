import type { Agent } from 'shared';
import { livePhase } from '../format.ts';
import type { LiveTurn } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';

/** Under the last message: one row per state (thinking, typing) with the avatars of the agents in it stacked. */
export default function LiveIndicators({ lives, agentById }: { lives: LiveTurn[]; agentById: Map<string, Agent> }) {
  const rows = { thinking: [] as { agent?: Agent; tool: string | null }[], typing: [] as { agent?: Agent; tool: string | null }[] };
  const seen = new Set<string>();
  for (const t of lives) {
    const p = livePhase(t);
    if (p.phase === 'settling') continue;
    const key = `${p.phase}:${t.agentId}`;
    if (seen.has(key)) continue; // the same agent twice in one state (queued turns) shows once
    seen.add(key);
    rows[p.phase].push({ agent: agentById.get(t.agentId), tool: p.tool });
  }
  return (
    <>
      {(['thinking', 'typing'] as const).map((phase) => {
        const who = rows[phase];
        if (!who.length) return null;
        const names = who.map((w) => w.agent?.name ?? 'Agent');
        // A Claude turn paused on AskUserQuestion is waiting for the user's answer, not working.
        const asking = who.every((w) => w.tool === 'AskUserQuestion');
        const tools = asking ? [] : [...new Set(who.map((w) => w.tool).filter(Boolean))];
        const label = `${names.join(', ')} ${names.length > 1 ? 'are' : 'is'} ${asking ? 'waiting for your answer' : phase}${tools.length ? ` (${tools.join(', ')})` : ''}`;
        return (
          <div key={phase} className="live-row" role="status" aria-label={label} title={label}>
            <div className="avatar-stack" aria-hidden>
              {who.slice(0, 4).map((w, i) => <div key={i} style={{ zIndex: 10 - i }}><AgentAvatar agent={w.agent} size={28} /></div>)}
            </div>
            <div className="live-bubble" aria-hidden>
              {phase === 'typing'
                ? <span className="dots"><i /><i /><i /></span>
                : asking ? <span>waiting for your answer</span>
                : <><span className="thinking-text">thinking…</span>{tools.length > 0 && <span>· <span className="tool">{tools.join(', ')}</span></span>}</>}
            </div>
            <span className="text-[13px] truncate" style={{ color: 'var(--ink-muted)' }} aria-hidden>
              {names.slice(0, 3).join(', ')}{names.length > 3 ? ` +${names.length - 3}` : ''}
            </span>
          </div>
        );
      })}
    </>
  );
}
