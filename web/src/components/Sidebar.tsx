import { useState } from 'react';
import { liveTurnsFor, useStore, visibleConversations } from '../store.ts';
import WorkspaceSwitcher from './WorkspaceSwitcher.tsx';
import { AgentAvatar } from './Avatar.tsx';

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
  const { conversations, activeId, trySelect, liveTurns, openPanel, selectedWorkspaceId } = useStore();
  const [showChannels, setShowChannels] = useState(true);
  const [showDMs, setShowDMs] = useState(true);
  const visible = visibleConversations(conversations, selectedWorkspaceId);
  const channels = visible.filter((c) => c.kind === 'group');
  const dms = visible.filter((c) => c.kind === 'direct');
  return (
    <aside className="flex flex-col min-h-0 min-w-0" style={{ background: "var(--sb-bg)", color: "var(--sb-text)" }}>
      <div className="flex items-center justify-between gap-2 px-4 shrink-0" style={{ height: 49, borderBottom: '1px solid var(--sb-border)' }}>
        <WorkspaceSwitcher />
        <button onClick={() => openPanel({ kind: 'new' })} title="New agent" className="w-8 h-8 rounded-full bg-white text-[var(--sb-bg)] grid place-items-center font-bold shrink-0">✎</button>
      </div>
      <nav className="flex-1 overflow-y-auto py-2">
        <Section title="Channels" open={showChannels} onToggle={() => setShowChannels(!showChannels)}>
          {channels.length === 0 && <div className="sb-item opacity-60 cursor-default">{selectedWorkspaceId ? 'No channels yet' : 'Add a workspace first'}</div>}
          {channels.map((c) => (
            <button key={c.id} className={`sb-item ${activeId === c.id ? 'active' : ''}`} onClick={() => void trySelect(c.id)}>
              <span className="opacity-70">#</span><span className="truncate">{c.title}</span>
              {liveTurnsFor(liveTurns, c.id).length > 0 && <span className="ml-auto w-2 h-2 rounded-full shrink-0" style={{ background: 'var(--green)' }} />}
            </button>
          ))}
          <button className="sb-item" onClick={() => openPanel(selectedWorkspaceId ? { kind: 'newChannel' } : { kind: 'addWorkspace' })}>
            <span className="w-5 h-5 rounded bg-white/20 grid place-items-center text-[13px] shrink-0">+</span>
            <span>{selectedWorkspaceId ? 'Add channel' : 'Add workspace'}</span>
          </button>
        </Section>
        <Section title="Direct messages" open={showDMs} onToggle={() => setShowDMs(!showDMs)}>
          {dms.map((c) => (
            <button key={c.id} className={`sb-item ${activeId === c.id ? 'active' : ''}`} onClick={() => void trySelect(c.id)}>
              <AgentAvatar agent={c.members[0]} size={20} className="rounded bg-white/90 grid place-items-center shrink-0 overflow-hidden" />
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
