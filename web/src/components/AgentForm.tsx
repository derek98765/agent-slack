import { useState } from 'react';
import type { Agent } from 'shared';
import { api, type AgentBody } from '../api.ts';
import { useStore } from '../store.ts';
import { parseBudget } from '../validate.ts';

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

export default function AgentForm({ agent, onCancel }: { agent?: Agent; onCancel?: () => void }) {
  const { closePanel, refresh, select } = useStore();
  void closePanel;
  const [f, setF] = useState({
    name: agent?.name ?? '', avatar: agent?.avatar ?? '🤖', description: agent?.description ?? '', persona: agent?.persona ?? '', model: agent?.model ?? '',
    workingDir: agent?.workingDir ?? '', askPatterns: (agent?.askPatterns ?? ['Bash(rm *)', 'Bash(git push *)']).join('\n'),
    disallowedTools: (agent?.disallowedTools ?? []).join('\n'), maxBudgetUsd: agent?.maxBudgetUsd?.toString() ?? '',
    isolation: agent?.isolation ?? 'dir', repoPath: agent?.repoPath ?? '', branch: agent?.branch ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const worktree = f.isolation === 'worktree';

  const submit = async () => {
    setError(null); setStatus('');
    const budget = parseBudget(f.maxBudgetUsd);
    if ('error' in budget) { setError(budget.error); return; }
    setSaving(true);
    const body: AgentBody = {
      name: f.name, avatar: f.avatar, description: f.description, persona: f.persona, model: f.model || null, workingDir: f.workingDir,
      askPatterns: lines(f.askPatterns), disallowedTools: lines(f.disallowedTools), maxBudgetUsd: budget.value,
      // Isolation is fixed after creation; in edit mode these echo the agent's values so the server sees no change.
      isolation: worktree ? 'worktree' : 'dir', repoPath: worktree ? f.repoPath : null, branch: worktree ? f.branch.trim() || null : null,
    };
    try {
      if (agent) {
        // Edit mode keeps the panel open so unsaved memory edits below are never discarded by this button.
        await api.updateAgent(agent.id, body);
        await refresh();
        setStatus('Saved');
      } else {
        const { conversation } = await api.createAgent(body);
        await refresh();
        await select(conversation.id);
        closePanel();
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  const field = 'field';
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input className={`${field} w-16`} value={f.avatar} onChange={set('avatar')} aria-label="Avatar" />
        <input className={field} placeholder="Name" value={f.name} onChange={set('name')} aria-label="Name" />
      </div>
      <input className={field} placeholder="Description, one line (an orchestrator routes work by it, e.g. “QA: tests features, finds bugs”)" value={f.description} onChange={set('description')} aria-label="Description" />
      <textarea className={field} rows={5} placeholder="Persona / system prompt" value={f.persona} onChange={set('persona')} aria-label="Persona" />
      {agent && (
        <div className="text-xs break-all" style={{ color: 'var(--ink-muted)' }}>
          Stored in <code>data/agents/{agent.id}/AGENT.md</code>. Edit it there with any editor; changes apply on the next reply.
        </div>
      )}
      <label className="block text-xs" style={{ color: 'var(--ink-muted)' }}>Isolation{agent && ' (fixed after creation)'}
        <select className={field} value={f.isolation} onChange={set('isolation')} disabled={!!agent} aria-label="Isolation">
          <option value="dir">Directory</option>
          <option value="worktree">Git worktree (own branch of a repo)</option>
        </select></label>
      {worktree ? (
        <>
          <input className={field} placeholder="Repository path (absolute)" value={f.repoPath} onChange={set('repoPath')} disabled={!!agent} aria-label="Repository path" />
          <input className={field} placeholder="Branch (blank = agent/<name>)" value={f.branch} onChange={set('branch')} disabled={!!agent} aria-label="Branch" />
          {agent && <div className="text-xs break-all" style={{ color: 'var(--ink-muted)' }}>Worktree: {agent.workingDir}</div>}
        </>
      ) : (
        <input className={field} placeholder="Working directory (absolute path)" value={f.workingDir} onChange={set('workingDir')} aria-label="Working directory" />
      )}
      <input className={field} placeholder="Model (blank = default, e.g. sonnet, opus)" value={f.model} onChange={set('model')} aria-label="Model" />
      <label className="block text-xs" style={{ color: 'var(--ink-muted)' }}>Ask before running (one pattern per line)
        <textarea className={field} rows={2} value={f.askPatterns} onChange={set('askPatterns')} /></label>
      <label className="block text-xs" style={{ color: 'var(--ink-muted)' }}>Disallowed tools (one per line)
        <textarea className={field} rows={2} value={f.disallowedTools} onChange={set('disallowedTools')} /></label>
      <input className={field} placeholder="Max budget USD per turn (blank = none)" value={f.maxBudgetUsd} onChange={set('maxBudgetUsd')} aria-label="Max budget" />
      {error && <div className="text-xs" style={{ color: '#E01E5A' }}>{error}</div>}
      <div className="flex gap-2 justify-end items-center">
        <span className="text-xs mr-auto" style={{ color: 'var(--ink-muted)' }}>{status}</span>
        {onCancel && <button onClick={onCancel} className="btn">Cancel</button>}
        <button onClick={() => void submit()} disabled={saving} className="btn primary">{agent ? 'Save' : 'Create'}</button>
      </div>
    </div>
  );
}
