import { useEffect, useState } from 'react';
import { api } from '../api.ts';

export default function MemoryEditor({ agentId, onDirtyChange }: { agentId: string; onDirtyChange?: (dirty: boolean) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState<string>('');
  const [status, setStatus] = useState<string>('');
  useEffect(() => { api.getMemory(agentId).then((m) => { setText(m.text); setSaved(m.text); }).catch((e) => setStatus(String(e))); }, [agentId]);
  useEffect(() => { onDirtyChange?.(text !== null && text !== saved); }, [text, saved, onDirtyChange]);
  if (text === null) return <div className="text-sm text-neutral-400">Loading memory…</div>;
  const save = async () => {
    try { await api.putMemory(agentId, text); setSaved(text); setStatus('Saved'); setTimeout(() => setStatus(''), 1500); }
    catch (e) { setStatus(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <div className="space-y-2">
      <div className="text-xs text-neutral-500">MEMORY.md — permanent notes the agent reads on every new session and updates itself.</div>
      <textarea className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono h-64" value={text} onChange={(e) => setText(e.target.value)} aria-label="Memory" />
      <div className="flex items-center gap-3 justify-end">
        <span className="text-xs text-neutral-500">{status}</span>
        <button onClick={() => void save()} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm">Save memory</button>
      </div>
    </div>
  );
}
