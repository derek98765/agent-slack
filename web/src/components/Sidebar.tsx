import { useState } from 'react';
import type { ConversationWithMembers } from 'shared';
import { useActivity, waitingByConversation } from '../activity.ts';
import { badgeFor, liveTurnsFor, splitChannels, useStore, visibleConversations } from '../store.ts';
import WorkspaceSwitcher from './WorkspaceSwitcher.tsx';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';

function Section({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <>
      <button className="sb-section" onClick={onToggle}>
        <span className="w-3 inline-flex"><Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} /></span>
        <span>{title}</span>
      </button>
      {open && children}
    </>
  );
}

/** Live dot and red badge at the end of a sidebar row. */
function RowEnd({ live, badge }: { live: boolean; badge: number }) {
  if (!live && !badge) return null;
  return (
    <span className="ml-auto flex items-center gap-1.5 shrink-0">
      {live && <span className="w-2 h-2 rounded-full" style={{ background: 'var(--green)' }} />}
      {badge > 0 && <span className="sb-badge" aria-label={`${badge} unread`}>{badge > 99 ? '99+' : badge}</span>}
    </span>
  );
}

export default function Sidebar() {
  const { conversations, activeId, trySelect, liveTurns, openPanel, openDetails, selectedWorkspaceId, unread } = useStore();
  const items = useActivity((s) => s.items);
  const [showChannels, setShowChannels] = useState(true);
  const [showTasks, setShowTasks] = useState(true);
  const [showDMs, setShowDMs] = useState(true);
  const visible = visibleConversations(conversations, selectedWorkspaceId);
  const { own: channels, tasks: taskChannels } = splitChannels(visible.filter((c) => c.kind === 'group'));
  const dms = visible.filter((c) => c.kind === 'direct');
  const waiting = waitingByConversation(items);
  // Slack-style: any unread reply makes the row bold; the badge counts what is for the user.
  const rowClass = (c: ConversationWithMembers) =>
    `sb-item ${activeId === c.id ? 'active' : ''} ${(unread[c.id] ?? 0) > 0 || badgeFor(c, unread, waiting) > 0 ? 'unread' : ''}`;
  return (
    <aside className="flex flex-col min-h-0 min-w-0" style={{ background: "var(--sb-grad)", color: "var(--sb-text)" }}>
      <div className="flex items-center justify-between gap-2 px-4 shrink-0" style={{ height: 49, borderBottom: '1px solid var(--sb-border)' }}>
        <WorkspaceSwitcher />
        <button onClick={() => openPanel({ kind: 'new' })} title="New agent" className="w-8 h-8 rounded-full bg-white text-[var(--sb-bg)] grid place-items-center font-bold shrink-0"><Icon name="edit" size={15} /></button>
      </div>
      <nav className="flex-1 overflow-y-auto py-2">
        <Section title="Channels" open={showChannels} onToggle={() => setShowChannels(!showChannels)}>
          {channels.length === 0 && <div className="sb-item opacity-60 cursor-default">{selectedWorkspaceId ? 'No channels yet' : 'Add a workspace first'}</div>}
          {channels.map((c) => (
            <button key={c.id} className={rowClass(c)} onClick={() => void trySelect(c.id)}>
              <span className="opacity-70">#</span><span className="truncate">{c.title}</span>
              <RowEnd live={liveTurnsFor(liveTurns, c.id).length > 0} badge={badgeFor(c, unread, waiting)} />
            </button>
          ))}
          <button className="sb-item" onClick={() => openPanel(selectedWorkspaceId ? { kind: 'newChannel' } : { kind: 'addWorkspace' })}>
            <span className="w-5 h-5 rounded bg-white/20 grid place-items-center text-[14px] shrink-0">+</span>
            <span>{selectedWorkspaceId ? 'Add channel' : 'Add workspace'}</span>
          </button>
        </Section>
        {taskChannels.length > 0 && (
          <Section title="Task channels" open={showTasks} onToggle={() => setShowTasks(!showTasks)}>
            {taskChannels.map((c) => (
              <button key={c.id} className={rowClass(c)} onClick={() => void trySelect(c.id)}>
                <span className="opacity-70">#</span><span className="truncate">{c.title}</span>
                <RowEnd live={liveTurnsFor(liveTurns, c.id).length > 0} badge={badgeFor(c, unread, waiting)} />
              </button>
            ))}
          </Section>
        )}
        <Section title="Direct messages" open={showDMs} onToggle={() => setShowDMs(!showDMs)}>
          {dms.map((c) => (
            <div key={c.id} className="sb-dm">
              <button className={rowClass(c)} onClick={() => void trySelect(c.id)}>
                <AgentAvatar agent={c.members[0]} size={20} className="rounded bg-white/90 grid place-items-center shrink-0 overflow-hidden" />
                <span className="truncate">{c.title}</span>
                <RowEnd live={liveTurnsFor(liveTurns, c.id).length > 0} badge={badgeFor(c, unread, waiting)} />
              </button>
              <button className="sb-edit" onClick={() => openDetails('about', c.id)} title={`Edit ${c.title}`} aria-label={`Edit ${c.title}`}><Icon name="edit" size={13} /></button>
            </div>
          ))}
          <button className="sb-item" onClick={() => openPanel({ kind: 'new' })}>
            <span className="w-5 h-5 rounded bg-white/20 grid place-items-center text-[14px] shrink-0">+</span>
            <span>Add agent</span>
          </button>
          <button className="sb-item" onClick={() => openPanel({ kind: 'import' })}>
            <span className="w-5 h-5 rounded bg-white/20 grid place-items-center shrink-0"><Icon name="download" size={12} /></span>
            <span>Import from ~/.claude</span>
          </button>
        </Section>
      </nav>
    </aside>
  );
}
