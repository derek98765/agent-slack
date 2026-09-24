import { useState } from 'react';
import type { ConversationWithMembers } from 'shared';
import { useStore } from '../store.ts';
import { parseBudget } from '../validate.ts';

/** Per-conversation caps. Channels get the agent-to-agent turn cap; every conversation gets the cost cap. */
export default function LimitsForm({ conv }: { conv: ConversationWithMembers }) {
  const updateLimits = useStore((s) => s.updateLimits);
  const spent = useStore((s) => (s.messages[conv.id] ?? []).reduce((sum, m) => sum + (m.costUsd ?? 0), 0));
  const [turns, setTurns] = useState(String(conv.maxAgentTurns));
  const [cost, setCost] = useState(conv.maxCostUsd?.toString() ?? '');
  const [orchestrator, setOrchestrator] = useState(conv.orchestratorId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setError(null); setStatus('');
    const budget = parseBudget(cost);
    if ('error' in budget) { setError(budget.error.replace('Max budget', 'Max cost')); return; }
    const n = Number(turns.trim());
    if (conv.kind === 'group' && (!Number.isInteger(n) || n < 0 || n > 100)) { setError('Max agent-to-agent turns must be a whole number from 0 to 100'); return; }
    setSaving(true);
    try {
      await updateLimits(conv.id, conv.kind === 'group' ? { maxAgentTurns: n, maxCostUsd: budget.value, orchestratorId: orchestrator || null } : { maxCostUsd: budget.value });
      setStatus('Saved');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <div className="p-4 space-y-2" style={{ borderTop: '1px solid var(--line)' }}>
      <div className="text-[13px] font-black">{conv.kind === 'group' ? 'Orchestrator and limits' : 'Limits'}</div>
      {conv.kind === 'group' && (
        <label className="block text-xs" style={{ color: 'var(--ink-muted)' }}>Orchestrator (handles messages with no @mention)
          <select className="field" value={orchestrator} onChange={(e) => setOrchestrator(e.target.value)} aria-label="Orchestrator">
            <option value="">None</option>
            {conv.members.map((m) => <option key={m.id} value={m.id}>{m.avatar} {m.name}</option>)}
          </select></label>
      )}
      {conv.kind === 'group' && (
        <label className="block text-xs" style={{ color: 'var(--ink-muted)' }}>Max agent-to-agent turns per message
          <input className="field" value={turns} onChange={(e) => setTurns(e.target.value)} inputMode="numeric" /></label>
      )}
      <label className="block text-xs" style={{ color: 'var(--ink-muted)' }}>Max cost USD for this conversation (blank = none)
        <input className="field" value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" /></label>
      <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>Spent so far: ${spent.toFixed(3)}</div>
      {error && <div className="text-xs" style={{ color: '#E01E5A' }}>{error}</div>}
      <div className="flex gap-2 justify-end items-center">
        <span className="text-xs mr-auto" style={{ color: 'var(--ink-muted)' }}>{status}</span>
        <button onClick={() => void save()} disabled={saving} className="btn primary">Save</button>
      </div>
    </div>
  );
}
