import type { ActivityItem } from 'shared';
import { headline, unreadItems, useActivity } from '../activity.ts';
import { useStore } from '../store.ts';
import { formatWhen, useTasks } from '../tasks.ts';
import { AgentAvatar } from './Avatar.tsx';
import { PiClipboardText } from 'react-icons/pi';

/** The Activity rail item: what needs the user, newest first. A click opens the message, the approval, or the task. */
export default function ActivityPage() {
  const items = useActivity((s) => s.items);
  const markRead = useActivity((s) => s.markRead);
  const { conversations, setView, jumpToMessage, selectWorkspace, selectedWorkspaceId } = useStore();
  const unread = unreadItems(items).length;

  const open = async (item: ActivityItem) => {
    if (!item.read) void markRead([item.id]);
    if (item.taskId && item.workspaceId) {
      if (item.workspaceId !== selectedWorkspaceId) await selectWorkspace(item.workspaceId);
      setView('task');
      await useTasks.getState().load(item.workspaceId);
      useTasks.getState().setOpen({ mode: 'edit', id: item.taskId });
      return;
    }
    if (!item.conversationId) return;
    setView('chat');
    await jumpToMessage(item.conversationId, item.messageId);
  };

  return (
    <main className="flex flex-col min-h-0 min-w-0 bg-white" style={{ gridColumn: '2 / -1' }}>
      <header className="task-head">
        <h1 className="font-black text-[19px]">Activity</h1>
        <span className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>{unread ? `${unread} unread` : 'All caught up'}</span>
        <button className="btn ml-auto" disabled={!unread} onClick={() => void markRead()}>Mark all as read</button>
      </header>
      <div className="flex-1 overflow-y-auto" role="list" aria-label="Activity">
        {items.length === 0 && (
          <p className="px-5 py-8 max-w-lg" style={{ color: 'var(--ink-muted)' }}>
            Nothing here yet. Agent replies in your DMs, agents mentioning you in a channel, questions from the PM, approval requests, and tasks assigned to you, moved to Review or ready for review show up here.
          </p>
        )}
        {items.map((item) => {
          const conv = conversations.find((c) => c.id === item.conversationId);
          const agent = item.agentId ? conv?.members.find((m) => m.id === item.agentId) : undefined;
          const isTask = item.kind === 'task_assigned' || item.kind === 'task_review' || item.kind === 'task_ready';
          return (
            <button key={item.id} role="listitem" className={`act-row ${item.read ? '' : 'unread'}`} onClick={() => void open(item)}>
              {isTask ? <span className="msg-avatar grid place-items-center" style={{ background: '#F2EFF2' }} aria-hidden><PiClipboardText size={20} /></span> : <AgentAvatar agent={agent} />}
              <span className="min-w-0">
                <span className="act-head block">{headline(item, agent?.name ?? 'An agent', conv?.kind === 'group' ? `#${conv.title}` : null)}</span>
                <span className="act-text block">{item.text}</span>
              </span>
              <span className="flex items-center gap-2 text-[13px] pt-0.5" style={{ color: 'var(--ink-muted)' }}>
                {formatWhen(item.createdAt)}
                {!item.read && <span className="act-dot" role="img" aria-label="unread" />}
              </span>
            </button>
          );
        })}
      </div>
    </main>
  );
}
