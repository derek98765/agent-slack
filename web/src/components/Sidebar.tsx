import { useState } from 'react';
import { ASSISTANT_ID, type ConversationWithMembers } from 'shared';
import { useActivity, waitingByConversation } from '../activity.ts';
import { badgeFor, liveTurnsFor, splitChannels, useStore, visibleConversations } from '../store.ts';
import WorkspaceSwitcher from './WorkspaceSwitcher.tsx';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { MoreButton, openMenuAt } from '../menu.tsx';
import { agentMenu, channelMenu } from '../menus.ts';
import { ownAgents, runAction, sidebarHints, type Hint } from '../onboarding.ts';

interface SectionAction { icon: string; label: string; onClick: () => void }

/** A collapsible sidebar section. Its actions (e.g. "+") show on the right while the header is hovered or focused. */
function Section({ title, open, onToggle, actions = [], children }: { title: string; open: boolean; onToggle: () => void; actions?: SectionAction[]; children: React.ReactNode }) {
  return (
    <>
      <div className="sb-section">
        <button className="sb-section-toggle" onClick={onToggle} aria-expanded={open}>
          <span className="w-3 inline-flex"><Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} /></span>
          <span>{title}</span>
        </button>
        {actions.length > 0 && (
          <span className="sb-section-actions">
            {actions.map((a) => (
              <button key={a.label} className="sb-section-action" onClick={a.onClick} title={a.label} aria-label={a.label}><Icon name={a.icon} size={14} /></button>
            ))}
          </span>
        )}
      </div>
      {open && children}
    </>
  );
}

/** An explanation in place of an empty section, with the one button that fills it. */
function SectionHint({ hint }: { hint: Hint }) {
  return (
    <div className="sb-hint">
      <p>{hint.text}</p>
      <button className="sb-hint-btn" onClick={() => runAction(hint.action)}>{hint.action.label}</button>
    </div>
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
  const { conversations, activeId, trySelect, liveTurns, openPanel, selectedWorkspaceId, unread, goHome, agentPage } = useStore();
  const items = useActivity((s) => s.items);
  const [showChannels, setShowChannels] = useState(true);
  const [showTasks, setShowTasks] = useState(true);
  const [showDMs, setShowDMs] = useState(true);
  const visible = visibleConversations(conversations, selectedWorkspaceId);
  const { own: channels, tasks: taskChannels } = splitChannels(visible.filter((c) => c.kind === 'group'));
  // The Assistant is always the first row.
  const dms = visible.filter((c) => c.kind === 'direct').sort((x, y) => Number(y.members[0]?.id === ASSISTANT_ID) - Number(x.members[0]?.id === ASSISTANT_ID));
  const hints = sidebarHints({ hasWorkspace: !!selectedWorkspaceId, channelCount: channels.length, ownAgentCount: ownAgents(dms.flatMap((c) => c.members)).length });
  const waiting = waitingByConversation(items);
  // Slack-style: any unread reply makes the row bold; the badge counts what is for the user.
  const rowClass = (c: ConversationWithMembers) =>
    `sb-item ${activeId === c.id ? 'active' : ''} ${(unread[c.id] ?? 0) > 0 || badgeFor(c, unread, waiting) > 0 ? 'unread' : ''}`;
  const channelRow = (c: ConversationWithMembers) => (
    <div key={c.id} className="sb-row" onContextMenu={(e) => openMenuAt(e, channelMenu(c))}>
      <button className={rowClass(c)} onClick={() => void trySelect(c.id)}>
        <span className="opacity-70">#</span><span className="truncate">{c.title}</span>
        <RowEnd live={liveTurnsFor(liveTurns, c.id).length > 0} badge={badgeFor(c, unread, waiting)} />
      </button>
      <MoreButton items={() => channelMenu(c)} label={`#${c.title}: more actions`} />
    </div>
  );
  return (
    <aside className="flex flex-col min-h-0 min-w-0" style={{ background: "var(--sb-grad)", color: "var(--sb-text)" }}>
      <div className="flex items-center justify-between gap-2 px-4 shrink-0" style={{ height: 49, borderBottom: '1px solid var(--sb-border)' }}>
        <WorkspaceSwitcher />
      </div>
      <nav className="flex-1 overflow-y-auto py-2 dark-scroll">
        <button className={`sb-item ${!activeId && !agentPage ? 'active' : ''}`} onClick={goHome}>
          <span className="w-5 inline-flex justify-center shrink-0"><Icon name="home" size={16} /></span><span>Home</span>
        </button>
        <Section title="Channels" open={showChannels} onToggle={() => setShowChannels(!showChannels)}
          actions={[selectedWorkspaceId
            ? { icon: 'plus', label: 'Add channel', onClick: () => openPanel({ kind: 'newChannel' }) }
            : { icon: 'plus', label: 'Add workspace', onClick: () => openPanel({ kind: 'addWorkspace' }) }]}>
          {hints.channels ? <SectionHint hint={hints.channels} /> : (
            <>
              {channels.map((c) => channelRow(c))}
              <button className="sb-item" onClick={() => openPanel({ kind: 'newChannel' })}>
                <span className="w-5 h-5 rounded bg-white/20 grid place-items-center text-[14px] shrink-0">+</span>
                <span>Add channel</span>
              </button>
            </>
          )}
        </Section>
        {taskChannels.length > 0 && (
          <Section title="Task channels" open={showTasks} onToggle={() => setShowTasks(!showTasks)}>
            {taskChannels.map((c) => channelRow(c))}
          </Section>
        )}
        <Section title="My Agents" open={showDMs} onToggle={() => setShowDMs(!showDMs)}
          actions={[{ icon: 'plus', label: 'Add agent', onClick: () => openPanel({ kind: 'new' }) }]}>
          {dms.map((c) => (
            <div key={c.id} className="sb-row" onContextMenu={(e) => c.members[0] && openMenuAt(e, agentMenu(c.members[0]))}>
              <button className={`${rowClass(c)} tall`} onClick={() => void trySelect(c.id)}>
                <AgentAvatar agent={c.members[0]} size={24} className="rounded bg-white/90 grid place-items-center shrink-0 overflow-hidden" />
                <span className="truncate">{c.title}</span>
                {c.members[0]?.id === ASSISTANT_ID && <span className="app-badge" title="Can set up the app for you">app</span>}
                <RowEnd live={liveTurnsFor(liveTurns, c.id).length > 0} badge={badgeFor(c, unread, waiting)} />
              </button>
              {c.members[0] && <MoreButton items={() => agentMenu(c.members[0])} label={`${c.title}: more actions`} />}
            </div>
          ))}
          {hints.agents && <SectionHint hint={hints.agents} />}
          <button className="sb-item" onClick={() => openPanel({ kind: 'new' })}>
            <span className="w-5 h-5 rounded bg-white/20 grid place-items-center text-[14px] shrink-0">+</span>
            <span>Add agent</span>
          </button>
        </Section>
      </nav>
    </aside>
  );
}
