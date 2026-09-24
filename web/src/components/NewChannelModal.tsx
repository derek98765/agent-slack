import { useEffect, useState } from 'react';
import type { Agent } from 'shared';
import { api } from '../api.ts';
import { useStore } from '../store.ts';

export default function NewChannelModal() {
  const { closePanel, createChannel } = useStore();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { api.agents().then(setAgents).catch((e) => setError(String(e))); }, []);

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ok = title.trim().length > 0 && picked.size >= 2;
  const submit = async () => {
    setSaving(true); setError(null);
    try { await createChannel(title.trim(), [...picked]); closePanel(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-30" onClick={closePanel}>
      <div className="bg-white rounded-xl shadow-2xl w-[520px] max-h-[90vh] overflow-y-auto p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-black text-[22px]">Create a channel</h2>
        <label className="block text-[13px] font-black">Name
          <div className="flex items-center gap-1 mt-1"><span style={{ color: 'var(--ink-muted)' }}>#</span>
            <input className="field" placeholder="e.g. launch" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Channel name" autoFocus /></div>
        </label>
        <div>
          <div className="text-[13px] font-black mb-1">Agents (pick at least 2)</div>
          <ul className="space-y-1 max-h-64 overflow-y-auto">
            {agents.map((a) => (
              <li key={a.id}>
                <label className="flex items-center gap-2 py-1 cursor-pointer">
                  <input type="checkbox" checked={picked.has(a.id)} onChange={() => toggle(a.id)} />
                  <span className="text-lg">{a.avatar}</span><span className="font-bold">{a.name}</span>
                  <span className="text-[12px] truncate" style={{ color: 'var(--ink-muted)' }}>{a.persona.split('\n')[0]}</span>
                </label>
              </li>
            ))}
            {agents.length < 2 && <li className="text-[13px]" style={{ color: 'var(--ink-muted)' }}>You need at least two agents first.</li>}
          </ul>
        </div>
        {error && <div className="text-xs" style={{ color: '#E01E5A' }}>{error}</div>}
        <div className="flex gap-2 justify-end">
          <button className="btn" onClick={closePanel}>Cancel</button>
          <button className="btn primary" disabled={!ok || saving} onClick={() => void submit()}>Create</button>
        </div>
      </div>
    </div>
  );
}
