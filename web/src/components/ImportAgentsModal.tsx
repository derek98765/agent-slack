import { useEffect, useState } from 'react';
import { api, type ImportCandidate } from '../api.ts';
import { useStore } from '../store.ts';
import Icon from './Icon.tsx';

/** Picks Claude Code subagent files from ~/.claude/agents and turns them into contacts. */
export default function ImportAgentsModal() {
  const { closePanel, refresh, select } = useStore();
  const [candidates, setCandidates] = useState<ImportCandidate[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.importCandidates().then(setCandidates).catch((e) => { setCandidates([]); setError(e instanceof Error ? e.message : String(e)); });
  }, []);

  const toggle = (file: string) => setPicked((s) => { const n = new Set(s); if (n.has(file)) n.delete(file); else n.add(file); return n; });

  const submit = async () => {
    setError(null); setBusy(true);
    try {
      const { created, skipped } = await api.importAgents([...picked]);
      await refresh();
      if (created[0]) {
        const conv = useStore.getState().conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === created[0].id);
        if (conv) await select(conv.id);
      }
      if (skipped.length && !created.length) { setError(`Nothing imported; skipped: ${skipped.join(', ')}`); return; }
      closePanel();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const available = candidates?.filter((c) => !c.imported) ?? [];

  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-20">
      <div className="relative bg-white rounded-lg shadow-xl w-[560px] max-h-[85vh] flex flex-col">
        <div className="px-5 pt-5">
          <h2 className="font-black text-[23px]">Import from ~/.claude/agents</h2>
          <p className="text-[14px] mt-1" style={{ color: 'var(--ink-muted)' }}>
            Each subagent file becomes a contact with its name, model, and system prompt as the persona. Tool allowlists and skills are not carried over.
          </p>
        </div>
        <div className="px-5 py-3 overflow-y-auto flex-1 space-y-2">
          {candidates === null && <div className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>Looking for agent files…</div>}
          {candidates?.length === 0 && <div className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>No agent files found in ~/.claude/agents.</div>}
          {candidates?.map((c) => (
            <label key={c.file} className={`flex items-start gap-2 p-2 rounded ${c.imported ? 'opacity-50' : 'hover:bg-[var(--hover-row)] cursor-pointer'}`}>
              <input type="checkbox" className="mt-1" checked={c.imported || picked.has(c.file)} disabled={c.imported || busy} onChange={() => toggle(c.file)} aria-label={`Import ${c.name}`} />
              <span className="min-w-0">
                <span className="font-black text-[15px]">{c.name}</span>
                {c.model && <span className="ml-2 text-[13px]" style={{ color: 'var(--ink-muted)' }}>{c.model}</span>}
                {c.imported && <span className="ml-2 text-[13px]" style={{ color: 'var(--ink-muted)' }}>already imported</span>}
                <span className="line-clamp-2 text-[13px]" style={{ color: 'var(--ink-muted)' }}>{c.description || c.file}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="px-5 pb-5 pt-3 space-y-3" style={{ borderTop: '1px solid var(--line)' }}>
          {error && <div className="text-xs" style={{ color: '#E01E5A' }}>{error}</div>}
          <div className="flex gap-2 justify-end">
            <button onClick={closePanel} className="btn">Cancel</button>
            <button onClick={() => void submit()} className="btn primary" disabled={busy || picked.size === 0 || available.length === 0}>
              Import {picked.size > 0 ? `${picked.size} agent${picked.size === 1 ? '' : 's'}` : ''}
            </button>
          </div>
        </div>
        <button className="icon-btn absolute !mt-0 top-3 right-3" onClick={closePanel} aria-label="Close" title="Close"><Icon name="x" size={16} /></button>
      </div>
    </div>
  );
}
