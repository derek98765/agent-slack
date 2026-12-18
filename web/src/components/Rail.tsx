import { Button } from './ui/Controls.tsx';
import { useEffect, useRef, useState } from 'react';
import { needsYouItems, useActivity, waitingByConversation } from '../activity.ts';
import type { ConversationWithMembers, LiveTurn, UnreadCounts } from 'shared';
import { badgeFor, liveTurnsFor, useStore, visibleConversations, type AccountSection, type ChatMode, type View } from '../store.ts';
import { UserAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';

/** The rail's places. DMs and Projects are the two lists of the 'chat' view (the store's `chatMode`, whose ids are older
 *  than their names); the rest are views of their own. */
type RailItem = { id: string; view: View; mode?: ChatMode; icon: string; label: string; size?: number };
const ITEMS: RailItem[] = [
  // A little smaller than the others: these two shapes fill more of their box.
  { id: 'dms', view: 'chat', mode: 'general', icon: 'chats', label: 'DMs', size: 20 },
  { id: 'projects', view: 'chat', mode: 'projects', icon: 'folder-open', label: 'Projects', size: 20 },
  { id: 'agents', view: 'agents', icon: 'users', label: 'Agents' },
  { id: 'task', view: 'task', icon: 'task', label: 'Task' },
  { id: 'activity', view: 'activity', icon: 'bell', label: 'Activity' },
];

/** What the rail's DMs and Projects carry (stages 48, 50 and 56), each for its own rows so nothing counts twice: `chat`
 *  the sum of the DMs list's badges (DMs, and channels with no project while there are any); `projects` the sum of
 *  what needs you in a project's threads, and whether an agent works in one (Projects' dot, only while nothing counts). */
export function railMarks(conversations: ConversationWithMembers[], unread: UnreadCounts, waiting: Record<string, number>, liveTurns: Record<string, LiveTurn>):
  { chat: number; projects: number; projectsLive: boolean } {
  const visible = visibleConversations(conversations);
  const inProject = (c: ConversationWithMembers) => c.kind === 'group' && !!c.workspaceId;
  const threads = visible.filter(inProject);
  return {
    chat: visible.filter((c) => !inProject(c)).reduce((n, c) => n + badgeFor(c, unread, waiting), 0),
    projects: threads.reduce((n, c) => n + badgeFor(c, unread, waiting), 0),
    projectsLive: threads.some((c) => liveTurnsFor(liveTurns, c.id).length > 0),
  };
}

/** The far-left column, like Slack's: DMs and Projects (the two lists of the 'chat' view), then Agents, Task and
 *  Activity. DMs and Projects each show their own list's badge (Projects, else a working dot while a project's agent
 *  works), Activity the unread items. Your avatar sits at the bottom and opens your profile and account settings. */
export default function Rail() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const chatMode = useStore((s) => s.chatMode);
  const showList = useStore((s) => s.showList);
  const leaveEditor = useStore((s) => s.leaveEditor);
  const conversations = useStore((s) => s.conversations);
  const unread = useStore((s) => s.unread);
  const liveTurns = useStore((s) => s.liveTurns);
  const items = useActivity((s) => s.items);
  const waiting = waitingByConversation(items);
  const marks = railMarks(conversations, unread, waiting, liveTurns);
  const counts: Record<string, number> = { dms: marks.chat, projects: marks.projects, activity: needsYouItems(items).length };
  // The browser tab shows what needs you, like Slack's "(3) Slack", so a turn that finishes in the background is visible.
  useEffect(() => { document.title = counts.activity ? `(${counts.activity}) Agent Chat` : 'Agent Chat'; }, [counts.activity]);
  return (
    <nav className="on-frame flex flex-col items-center gap-1 pt-2 relative" aria-label="Sections">
      {ITEMS.map((it) => {
        const n = counts[it.id] ?? 0;
        const active = view === it.view && (!it.mode || chatMode === it.mode);
        // The working dot: Projects only, while no badge shows.
        const dot = it.id === 'projects' && !n && marks.projectsLive;
        // DMs and Projects count unread replies and what needs you; Activity's is Needs you items.
        const label = n ? `${it.label}, ${n} ${it.view === 'chat' ? 'unread or need you' : 'unread'}` : dot ? `${it.label}, an agent is working` : it.label;
        return (
          <Button appearance="plain" key={it.id} className={`rail-item ${active ? 'active' : ''}`}
            onClick={() => leaveEditor(() => { if (it.mode) { void showList(it.mode); return; } if (it.view === 'agents') useStore.setState({ agentsProfile: null }); setView(it.view); })}
            aria-label={label} aria-current={active ? 'page' : undefined}>
            <span className="rail-icon">
              <Icon name={it.icon} size={it.size ?? 22} filled={active} stroke={1.6} />
              {n > 0 && <span key={n} className="rail-badge" aria-hidden>{n > 99 ? '99+' : n}</span>}
              {dot && <span className="rail-dot" aria-hidden />}
            </span>
            <span className="text-2xs font-bold">{it.label}</span>
          </Button>
        );
      })}
      <MeMenu />
    </nav>
  );
}

/** Your avatar at the bottom of the rail; opens a menu with Profile and Account settings. They are one modal, so the
 *  profile has one form: Profile opens it on your profile, Account settings on the settings after it. A workspace's
 *  settings are in the workspace menu. */
function MeMenu() {
  const profile = useStore((s) => s.profile);
  const openAccount = useStore((s) => s.openAccount);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const avatar = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // Opened with the keyboard: start on the first row. With the mouse no row is marked until you point at one.
  const byKey = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    (byKey.current ? rows()[0] : menu.current)?.focus();
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const rows = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  const show = (keyboard: boolean) => { byKey.current = keyboard; setOpen(true); };
  const close = () => { avatar.current?.focus(); setOpen(false); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show(true); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === 'Tab') { close(); return; } // moves on from the avatar
    const all = rows(), at = all.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' ? (at + 1) % all.length
      : e.key === 'ArrowUp' ? (at <= 0 ? all.length : at) - 1
      : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    all[to].focus();
  };

  // Focus goes to the avatar first, so that's where the modal puts it back.
  const go = (section: AccountSection) => { close(); openAccount(section); };
  // Pointing at a row focuses it, so the mouse and the arrow keys never mark two rows.
  const row = (icon: string, label: string, section: AccountSection) => (
    <Button appearance="plain" role="menuitem" tabIndex={-1} className="ws-menu-item text-sm" onClick={() => go(section)}
      onMouseEnter={(e) => e.currentTarget.focus()} onMouseLeave={() => menu.current?.focus()}>
      <Icon name={icon} size={16} />{label}
    </Button>
  );

  return (
    <div ref={root} className="mt-auto" onKeyDown={onKeyDown}>
      <Button appearance="plain" ref={avatar} className="rail-me" onClick={(e) => (open ? close() : show(e.detail === 0))} data-tip={profile.displayName} data-tip-side="right" aria-label="Profile and account settings" aria-haspopup="menu" aria-expanded={open}>
        <UserAvatar profile={profile} size={38} />
      </Button>
      {open && (
        <div ref={menu} className="me-menu" role="menu" aria-label="Profile and account settings" tabIndex={-1}>
          <div className="flex items-center gap-2.5 px-2 py-1.5">
            <UserAvatar profile={profile} size={32} />
            <span className="font-black text-base truncate">{profile.displayName}</span>
          </div>
          <div className="my-1 border-t border-line" />
          {row('user', 'Profile', 'profile')}
          {row('gear', 'Account settings', 'appearance')}
        </div>
      )}
    </div>
  );
}
