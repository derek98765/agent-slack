import { useState } from 'react';
import type { Agent } from 'shared';
import { api, type AgentBody } from '../api.ts';
import { useStore } from '../store.ts';

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

export default function AgentForm({ agent }: { agent?: Agent }) {
  const { closePanel, refresh, select } = useStore();
  const [f, setF] = useState({
    name: agent?.name ?? '', avatar: agent?.avatar ?? '🤖', persona: agent?.persona ?? '', model: agent?.model ?? '',
    workingDir: agent?.workingDir ?? '', askPatterns: (agent?.askPatterns ?? ['Bash(rm *)', 'Bash(git push *)']).join('\n'),
    disallowedTools: (agent?.disallowedTools ?? []).join('\n'), maxBudgetUsd: agent?.maxBudgetUsd?.toString() ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async () => {
    setSaving(true); setError(null);
    const body: AgentBody = {
      name: f.name, avatar: f.avatar, persona: f.persona, model: f.model || null, workingDir: f.workingDir,
      askPatterns: lines(f.askPatterns), disallowedTools: lines(f.disallowedTools),
      maxBudgetUsd: f.maxBudgetUsd.trim() === '' ? null : Number(f.maxBudgetUsd),
    };
    try {
      if (agent) await api.updateAgent(agent.id, body);
      else { const { conversation } = await api.createAgent(body); await refresh(); await select(conversation.id); }
      await refresh();
      closePanel();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  const field = 'w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input className={`${field} w-16`} value={f.avatar} onChange={set('avatar')} aria-label="Avatar" />
        <input className={field} placeholder="Name" value={f.name} onChange={set('name')} aria-label="Name" />
      </div>
      <textarea className={field} rows={5} placeholder="Persona / system prompt" value={f.persona} onChange={set('persona')} aria-label="Persona" />
      <input className={field} placeholder="Working directory (absolute path)" value={f.workingDir} onChange={set('workingDir')} aria-label="Working directory" />
      <input className={field} placeholder="Model (blank = default, e.g. sonnet, opus)" value={f.model} onChange={set('model')} aria-label="Model" />
      <label className="block text-xs text-neutral-500">Ask before running (one pattern per line)
        <textarea className={field} rows={2} value={f.askPatterns} onChange={set('askPatterns')} /></label>
      <label className="block text-xs text-neutral-500">Disallowed tools (one per line)
        <textarea className={field} rows={2} value={f.disallowedTools} onChange={set('disallowedTools')} /></label>
      <input className={field} placeholder="Max budget USD per turn (blank = none)" value={f.maxBudgetUsd} onChange={set('maxBudgetUsd')} aria-label="Max budget" />
      {error && <div className="text-xs text-red-600">{error}</div>}
      <div className="flex gap-2 justify-end">
        <button onClick={closePanel} className="px-3 py-1.5 rounded-lg border border-neutral-300 text-sm">Cancel</button>
        <button onClick={() => void submit()} disabled={saving} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm disabled:opacity-40">{agent ? 'Save' : 'Create'}</button>
      </div>
    </div>
  );
}
