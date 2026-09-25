import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { useSaver } from '../saveGroup.tsx';

/** MEMORY.md for one agent. Inside a save group it saves with the group's button; otherwise it has its own. */
export default function MemoryEditor({ agentId }: { agentId: string }) {
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState<string>('');
  const [status, setStatus] = useState<string>('');
  useEffect(() => { api.getMemory(agentId).then((m) => { setText(m.text); setSaved(m.text); }).catch((e) => setStatus(String(e))); }, [agentId]);
  const persist = async () => { if (text === null) return; await api.putMemory(agentId, text); setSaved(text); };
  const grouped = useSaver(`memory-${agentId}`, { dirty: text !== null && text !== saved, save: persist });
  if (text === null) return <div className="text-sm text-neutral-400">{status || 'Loading memory…'}</div>;
  const save = async () => {
    try { await persist(); setStatus('Saved'); setTimeout(() => setStatus(''), 1500); }
    catch (e) { setStatus(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <div className="space-y-2">
      <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>MEMORY.md — permanent notes the agent reads on every new session and updates itself.</div>
      <textarea className="field font-mono h-72" value={text} onChange={(e) => setText(e.target.value)} aria-label="Memory" />
      {!grouped && (
        <div className="flex items-center gap-3 justify-end">
          <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>{status}</span>
          <button onClick={() => void save()} className="btn primary">Save memory</button>
        </div>
      )}
    </div>
  );
}
