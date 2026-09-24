import { useState } from 'react';
import { liveTurnsFor, useStore } from '../store.ts';

function Section({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <>
      <button className="sb-section" onClick={onToggle}>
        <span className="text-[10px] w-3 inline-block">{open ? '▼' : '▶'}</span>
        <span>{title}</span>
      </button>
      {open && children}
    </>
  );
}

export default function Sidebar() {
  const { conversations, activeId, trySelect, liveTurns, openPanel } = useStore();
  const [showChannels, setShowChannels] = useState(true);
  const [showDMs, setShowDMs] = useState(true);
  const channels = conversations.filter((c) => c.kind === 'group');
  const dms = conversations.filter((c) => c.kind === 'direct');
  return (
    <aside className="flex flex-col overflow-hidden" style={{ background: 'var(--sb-bg)', color: 'var(--sb-text)' }}>
      <div className="flex items-center justify-between px-4 shrink-0" style={{ height: 49, borderBottom: '1px solid var(--sb-border)' }}>
        <button className="font-black text-white text-[17px] flex items-center gap-1">Agent Chat <span className="text-xs">▾</span></button>
        <button onClick={() => openPanel({ kind: 'new' })} title="New agent" className="w-8 h-8 rounded-full bg-white text-[var(--sb-bg)] grid place-items-center font-bold">✎</button>
      </div>
      <nav className="flex-1 overflow-y-auto py-2">
        <Section title="Channels" open={showChannels} onToggle={() => setShowChannels(!showChannels)}>
          {channels.length === 0 && <div className="sb-item opacity-60 cursor-default">No channels yet</div>}
          {channels.map((c) => (
            <button key={c.id} className={`sb-item ${activeId === c.id ? 'active' : ''}`} onClick={() => void trySelect(c.id)}>
              <span className="opacity-70">#</span><span className="truncate">{c.title}</span>
              {liveTurnsFor(liveTurns, c.id).length > 0 && <span className="ml-auto w-2 h-2 rounded-full shrink-0" style={{ background: 'var(--green)' }} />}
            </button>
          ))}
          <button className="sb-item" onClick={() => openPanel({ kind: 'newChannel' })}>
            <span className="w-5 h-5 rounded bg-white/20 grid place-items-center text-[13px] shrink-0">+</span>
            <span>Add channel</span>
          </button>
        </Section>
        <Section title="Direct messages" open={showDMs} onToggle={() => setShowDMs(!showDMs)}>
          {dms.map((c) => (
            <button key={c.id} className={`sb-item ${activeId === c.id ? 'active' : ''}`} onClick={() => void trySelect(c.id)}>
              <span className="w-5 h-5 rounded bg-white/90 grid place-items-center text-[13px] shrink-0">{c.members[0]?.avatar ?? '💬'}</span>
              <span className="truncate">{c.title}</span>
              {liveTurnsFor(liveTurns, c.id).length > 0 && <span className="ml-auto w-2 h-2 rounded-full shrink-0" style={{ background: 'var(--green)' }} />}
            </button>
          ))}
          <button className="sb-item" onClick={() => openPanel({ kind: 'new' })}>
            <span className="w-5 h-5 rounded bg-white/20 grid place-items-center text-[13px] shrink-0">+</span>
            <span>Add agent</span>
          </button>
          <button className="sb-item" onClick={() => openPanel({ kind: 'import' })}>
            <span className="w-5 h-5 rounded bg-white/20 grid place-items-center text-[13px] shrink-0">⇣</span>
            <span>Import from ~/.claude</span>
          </button>
        </Section>
      </nav>
    </aside>
  );
}
