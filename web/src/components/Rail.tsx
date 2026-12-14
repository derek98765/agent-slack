import { Button } from './ui/Controls.tsx';
import { useEffect, useRef, useState } from 'react';
import { needsYouItems, useActivity, waitingByConversation } from '../activity.ts';
import type { ConversationWithMembers, LiveTurn, UnreadCounts } from 'shared';
import { badgeFor, liveTurnsFor, useStore, visibleConversations, type AccountSection, type View } from '../store.ts';
import { UserAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';

const ITEMS: { view: View; icon: string; label: string }[] = [
  { view: 'chat', icon: 'home', label: 'Home' },
  { view: 'agents', icon: 'users', label: 'Agents' },
  { view: 'task', icon: 'task', label: 'Task' },
  { view: 'activity', icon: 'bell', label: 'Activity' },
];

/** What Home's two lists hold (stages 48, 50 and 56), each for its own rows so nothing counts twice: `chat` the sum of
 *  Chat's badges (DMs, and channels with no project while there are any); `projects` the sum of what needs you in a
 *  project's threads, and whether an agent works in one. The switch's Work half shows the latter (its dot only while
 *  nothing needs you); the rail's Home item adds both up (`chatMark`). */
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

/** The rail's Home item (stage 50): both lists' badges added up, and the working dot when only a project is busy (nothing
 *  to count and an agent working in a project's thread). */
export function chatMark(marks: ReturnType<typeof railMarks>): { n: number; dot: boolean } {
  const n = marks.chat + marks.projects;
  return { n, dot: !n && marks.projectsLive };
}

/** The far-left column, like Slack's: the views, starting with Home (its view id is still 'chat'). Home shows the sum of
 *  both its lists' badges (else a working dot while a project's agent works), Activity the unread items. Your avatar
 *  sits at the bottom and opens your profile and account settings. */
export default function Rail() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const leaveEditor = useStore((s) => s.leaveEditor);
  const conversations = useStore((s) => s.conversations);
  const unread = useStore((s) => s.unread);
  const liveTurns = useStore((s) => s.liveTurns);
  const items = useActivity((s) => s.items);
  const waiting = waitingByConversation(items);
  const chat = chatMark(railMarks(conversations, unread, waiting, liveTurns));
  const counts: Record<View, number> = {
    chat: chat.n,
    task: 0,
    activity: needsYouItems(items).length,
    agents: 0,
  };
  // The browser tab shows what needs you, like Slack's "(3) Slack", so a turn that finishes in the background is visible.
  useEffect(() => { document.title = counts.activity ? `(${counts.activity}) Agent Chat` : 'Agent Chat'; }, [counts.activity]);
  return (
    <nav className="on-frame flex flex-col items-center gap-1 pt-2 relative" aria-label="Sections">
      {ITEMS.map((it) => {
        const n = counts[it.view];
        // The working dot: Home only, while no badge shows.
        const dot = it.view === 'chat' && chat.dot;
        // Home's count mixes unread replies and what needs you (both lists); Activity's is Needs you items.
        const label = n ? `${it.label}, ${n} ${it.view === 'chat' ? 'unread or need you' : 'unread'}` : dot ? `${it.label}, an agent is working` : it.label;
        return (
          <Button appearance="plain" key={it.view} className={`rail-item ${view === it.view ? 'active' : ''}`} onClick={() => leaveEditor(() => { if (it.view === 'agents') useStore.setState({ agentsProfile: null }); setView(it.view); })}
            aria-label={label} aria-current={view === it.view ? 'page' : undefined}>
            <span className="rail-icon">
              <Icon name={it.icon} size={22} filled={view === it.view} stroke={1.6} />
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
