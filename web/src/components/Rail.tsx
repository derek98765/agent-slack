import { useEffect, useRef, useState } from 'react';
import { unreadItems, useActivity, waitingByConversation } from '../activity.ts';
import { badgeFor, useStore, type View } from '../store.ts';
import { UserAvatar } from './Avatar.tsx';
import ChatBubblesIcon from './ChatBubblesIcon.tsx';
import TaskListIcon from './TaskListIcon.tsx';
import type { IconType } from 'react-icons';
import { IoNotifications, IoNotificationsOutline } from 'react-icons/io5';
import { PiUsersThree, PiUsersThreeFill } from 'react-icons/pi';

const ChatOutline: IconType = ({ size }) => <ChatBubblesIcon size={Number(size)} filled={false} />;
const ChatFilled: IconType = ({ size }) => <ChatBubblesIcon size={Number(size)} filled />;
const TaskOutline: IconType = ({ size }) => <TaskListIcon size={Number(size)} />;
const TaskFilled: IconType = ({ size }) => <TaskListIcon size={Number(size)} filled />;

const ITEMS: { view: View; icon: IconType; iconActive: IconType; label: string }[] = [
  { view: 'chat', icon: ChatOutline, iconActive: ChatFilled, label: 'Chat' },
  { view: 'agents', icon: PiUsersThree, iconActive: PiUsersThreeFill, label: 'Agents' },
  { view: 'task', icon: TaskOutline, iconActive: TaskFilled, label: 'Task' },
  { view: 'activity', icon: IoNotificationsOutline, iconActive: IoNotifications, label: 'Activity' },
];

/** The rail beside the workspace bar, like Slack's. Chat shows the sum of the sidebar badges, Activity the unread
 *  items. Your avatar sits at the bottom and opens profile and settings. */
export default function Rail() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const conversations = useStore((s) => s.conversations);
  const unread = useStore((s) => s.unread);
  const items = useActivity((s) => s.items);
  const waiting = waitingByConversation(items);
  const counts: Record<View, number> = {
    chat: conversations.reduce((n, c) => n + badgeFor(c, unread, waiting), 0),
    task: 0,
    activity: unreadItems(items).length,
    agents: 0,
  };
  // The browser tab shows what needs you, like Slack's "(3) Slack", so a turn that finishes in the background is visible.
  useEffect(() => { document.title = counts.activity ? `(${counts.activity}) Agent Chat` : 'Agent Chat'; }, [counts.activity]);
  return (
    <nav className="flex flex-col items-center gap-1 pt-3 relative" style={{ background: 'var(--rail-grad)' }} aria-label="Sections">
      {ITEMS.map((it) => {
        const n = counts[it.view];
        return (
          <button key={it.view} className={`rail-item ${view === it.view ? 'active' : ''}`} onClick={() => setView(it.view)}
            aria-label={n ? `${it.label}, ${n} unread` : it.label} aria-current={view === it.view ? 'page' : undefined}>
            <span className="rail-icon">{view === it.view ? <it.iconActive size={26} aria-hidden /> : <it.icon size={26} aria-hidden />}{n > 0 && <span className="rail-badge" aria-hidden>{n > 99 ? '99+' : n}</span>}</span>
            <span className="text-[12px] font-bold">{it.label}</span>
          </button>
        );
      })}
      <MeMenu />
    </nav>
  );
}

/** Your avatar at the bottom of the rail; opens a menu with your profile and the workspace settings. */
function MeMenu() {
  const profile = useStore((s) => s.profile);
  const openPanel = useStore((s) => s.openPanel);
  const hasWorkspace = useStore((s) => s.workspaces.some((w) => w.id === s.selectedWorkspaceId));
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const go = (panel: 'profile' | 'workspaceSettings') => { setOpen(false); openPanel({ kind: panel }); };

  return (
    <div ref={root} className="mt-auto">
      <button className="rail-me" onClick={() => setOpen(!open)} title={profile.displayName} aria-label="Profile and settings" aria-haspopup="menu" aria-expanded={open}>
        <UserAvatar profile={profile} size={46} />
      </button>
      {open && (
        <div className="me-menu" role="menu">
          <div className="flex items-center gap-2.5 px-2 py-1.5">
            <UserAvatar profile={profile} size={36} />
            <span className="font-black text-[16px] truncate">{profile.displayName}</span>
          </div>
          <div className="my-1" style={{ borderTop: '1px solid var(--line)' }} />
          <button role="menuitem" className="ws-menu-item text-[15px]" onClick={() => go('profile')}>Profile</button>
          {hasWorkspace && <button role="menuitem" className="ws-menu-item text-[15px]" onClick={() => go('workspaceSettings')}>Workspace settings</button>}
        </div>
      )}
    </div>
  );
}
