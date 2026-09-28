import { AGENT_STATUSES, ASSISTANT_ID, PM_ID, TASK_PRIORITIES, TASK_STATUSES, type ActivityItem, type Agent, type AgentStatus, type ConversationWithMembers, type Message, type Task, type WorkspaceInfo } from 'shared';
import { useActivity } from './activity.ts';
import { api } from './api.ts';
import { composer } from './composer.ts';
import { openActivityItem } from './notify.ts';
import { copyText, useMenu, type MenuSpec } from './menu.tsx';
import { linkTo } from './nav.ts';
import { localFileUrl, useViewer } from './files.ts';
import { isAgentWorking, isWorking, useStore } from './store.ts';
import { chooseWorkspaceFolder } from './components/LaptopBanners.tsx';
import { columnOf, useTasks } from './tasks.ts';

const st = () => useStore.getState();
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Every item in these menus is built from what the app can already do; destructive ones still ask to confirm. */

function readItems(conversationId: string): MenuSpec {
  const unread = (st().unread[conversationId] ?? 0) > 0;
  return [unread
    ? { icon: 'check-circle', label: 'Mark as read', onSelect: () => st().markRead(conversationId) }
    : { icon: 'unread', label: 'Mark as unread', onSelect: () => st().markUnread(conversationId) }];
}

/** The PM and the Assistant can't be deleted. */
export const permanent = (agentId: string) => agentId === PM_ID || agentId === ASSISTANT_ID;

export const dmOf = (agentId: string) => st().conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === agentId);

async function deleteAgent(agent: Agent): Promise<void> {
  if (!confirm(`Delete ${agent.name} and its chat history? MEMORY.md stays on disk.`)) return;
  await api.deleteAgent(agent.id);
  await st().refresh();
}

/** Vacationing pauses the agent: the server skips its turns until it is back at work. */
async function setStatus(agent: Agent, status: AgentStatus): Promise<void> {
  if ((agent.status ?? 'working') === status) return;
  await api.updateAgent(agent.id, { status });
  await st().refresh();
  useMenu.getState().showToast(status === 'vacation' ? `${agent.name} is on vacation 🌴` : `${agent.name} is back at work`);
}

/** An agent: a sidebar DM row, an avatar or name on a message, or an @mention. */
export function agentMenu(agent: Agent): MenuSpec {
  const dm = dmOf(agent.id);
  const active = st().conversations.find((c) => c.id === st().activeId);
  const canMention = active?.kind === 'group' && active.members.some((m) => m.id === agent.id) && !!composer.mention && st().view === 'chat' && !st().agentPage;
  // In the open channel, an agent that is running or queued can be stopped on its own (the orchestrator stops the round).
  const canStop = active?.kind === 'group' && st().view === 'chat' && !st().agentPage && isAgentWorking(st(), active.id, agent.id);
  return [
    canStop && {
      icon: 'stop',
      label: active!.orchestratorId === agent.id ? `Stop ${agent.name} (stops everything here)` : `Stop ${agent.name}`,
      danger: true, onSelect: () => st().stopAgent(agent.id, active!.id),
    },
    canStop && 'sep',
    dm && { icon: 'chat', label: 'Open DM', onSelect: () => st().openConversation(dm.id) },
    { icon: 'user', label: 'View profile', onSelect: () => st().openAgent(agent.id) },
    dm && { icon: 'sliders', label: 'Edit settings', onSelect: () => st().openDetails('about', dm.id) },
    canMention && { icon: 'at', label: `Mention in #${active!.title}`, onSelect: () => composer.mention?.(agent.name) },
    {
      icon: 'smile', label: 'Status', submenu: AGENT_STATUSES.map((s) => ({
        label: s.emoji ? `${s.label} ${s.emoji}` : s.label, hint: s.hint, checked: (agent.status ?? 'working') === s.id,
        onSelect: () => setStatus(agent, s.id),
      })),
    },
    'sep',
    ...(dm ? readItems(dm.id) : []),
    { icon: 'copy', label: 'Copy name', onSelect: () => copyText(agent.name, 'Name copied') },
    // The PM and the Assistant are always there.
    !permanent(agent.id) && 'sep',
    !permanent(agent.id) && { icon: 'trash', label: 'Delete agent', danger: true, onSelect: () => deleteAgent(agent) },
  ];
}

/** A channel row in the sidebar. */
export function channelMenu(conv: ConversationWithMembers): MenuSpec {
  return [
    { icon: 'arrow-up-right', label: 'Open', onSelect: () => st().openConversation(conv.id) },
    conv.taskId && conv.workspaceId && { icon: 'task', label: 'Open task', onSelect: () => st().openTask(conv.taskId!, conv.workspaceId!) },
    { icon: 'star', label: conv.starred ? 'Unstar this channel' : 'Star this channel', onSelect: () => st().updateLimits(conv.id, { starred: !conv.starred }) },
    'sep',
    ...readItems(conv.id),
    { icon: 'info', label: 'Details', onSelect: () => st().openDetails('about', conv.id) },
    'sep',
    { icon: 'copy', label: 'Copy name', onSelect: () => copyText(`#${conv.title}`, 'Name copied') },
    { icon: 'link', label: 'Copy link', onSelect: () => copyText(linkTo(conv.id), 'Link copied') },
    'sep',
    {
      icon: 'eraser',
      label: isWorking(st(), conv.id) ? 'Clear history (agents are working)' : 'Clear history', danger: true, disabled: isWorking(st(), conv.id), onSelect: async () => {
        if (!confirm(`Clear all messages in #${conv.title}? The agents start fresh sessions next time. Their MEMORY.md is kept.`)) return;
        await st().clearHistory(conv.id);
      },
    },
    {
      icon: 'trash',
      label: 'Delete channel', danger: true, onSelect: async () => {
        if (!confirm(`Delete #${conv.title} and its history? The agents themselves are kept.`)) return;
        await st().deleteChannel(conv.id);
      },
    },
  ];
}

/** The text a message shows (its text blocks), without the attachment footer. */
export function messageText(m: Pick<Message, 'text' | 'blocks'>): string {
  return m.text || m.blocks.map((b) => (b.type === 'text' ? b.text : '')).filter(Boolean).join('\n\n');
}

/** The text selected inside `el`, if any. */
export function selectionIn(el: HTMLElement | null): string {
  const sel = window.getSelection();
  if (!el || !sel || sel.isCollapsed || !sel.rangeCount) return '';
  return el.contains(sel.getRangeAt(0).commonAncestorContainer) ? sel.toString() : '';
}

/** A message. `selection` is the text selected in it (Copy selection comes first). */
export function messageMenu(m: { id: string; conversationId: string; text: string; sender: Message['sender'] }, sender: Agent | undefined, selection: string): MenuSpec {
  const conv = st().conversations.find((c) => c.id === m.conversationId);
  const inChannel = conv?.kind === 'group';
  return [
    selection && { icon: 'copy', label: 'Copy selection', onSelect: () => copyText(selection) },
    selection && 'sep',
    m.text && { icon: 'type', label: 'Copy text', onSelect: () => copyText(m.text, 'Text copied') },
    { icon: 'link', label: 'Copy link', onSelect: () => copyText(linkTo(m.conversationId, m.id), 'Link copied') },
    'sep',
    composer.quote && m.text && { icon: 'reply', label: 'Reply with quote', onSelect: () => composer.quote?.(selection || m.text) },
    inChannel && sender && composer.mention && { icon: 'at', label: `Mention ${sender.name}`, onSelect: () => composer.mention?.(sender.name) },
    'sep',
    { icon: 'unread', label: 'Mark unread from here', onSelect: () => st().markUnread(m.conversationId, m.id) },
  ];
}

/** Copies an image as PNG (the clipboard only takes PNG everywhere). */
async function copyImage(src: string): Promise<void> {
  const blob = await (await fetch(src)).blob();
  let png = blob;
  if (blob.type !== 'image/png') {
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width; canvas.height = bmp.height;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0);
    png = await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('could not convert the image'))), 'image/png'));
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  useMenu.getState().showToast('Image copied');
}

/** A file name for Save image: the served file's own name, or the local path's. */
export function imageName(src: string): string {
  try {
    const u = new URL(src, 'http://x');
    const name = (u.searchParams.get('path') ?? u.pathname).split('/').pop();
    if (name && /\.\w+$/.test(name)) return name;
  } catch { /* a data: URL */ }
  return 'image.png';
}

function saveImage(src: string, name: string): void {
  const a = document.createElement('a');
  a.href = src;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** An image in a message, or in the composer's attachments (`onRemove`). */
export function imageMenu(src: string, name: string, onRemove?: () => void): MenuSpec {
  return [
    { icon: 'maximize', label: 'Open full size', onSelect: () => window.open(src, '_blank', 'noopener') },
    { icon: 'copy', label: 'Copy image', onSelect: () => copyImage(src).catch((e) => alert(`Couldn't copy the image: ${errText(e)}`)) },
    { icon: 'download', label: 'Save image', onSelect: () => saveImage(src, name) },
    onRemove && 'sep',
    onRemove && { icon: 'trash', label: 'Remove', danger: true, onSelect: onRemove },
  ];
}

export function linkMenu(href: string): MenuSpec {
  return [
    { icon: 'external', label: 'Open link', onSelect: () => (href.startsWith('#/') ? (location.hash = href) : window.open(href, '_blank', 'noopener')) },
    { icon: 'link', label: 'Copy link', onSelect: () => copyText(href.startsWith('#/') ? `${location.origin}${location.pathname}${href}` : href, 'Link copied') },
  ];
}

/** A file an agent made: open it in the viewer, download it, or copy its path. */
export function fileMenu(conversationId: string, path: string, exists: boolean): MenuSpec {
  return [
    exists && { icon: 'arrow-up-right', label: 'Open', onSelect: () => useViewer.getState().show({ kind: 'file', conversationId, path }) },
    exists && { icon: 'download', label: 'Download', onSelect: () => { location.href = localFileUrl(conversationId, path, true); } },
    { icon: 'copy', label: 'Copy path', onSelect: () => copyText(path, 'Path copied') },
  ];
}

export function codeMenu(code: string): MenuSpec {
  return [{ icon: 'code', label: 'Copy code', onSelect: () => copyText(code.replace(/\n$/, ''), 'Code copied') }];
}

/** A tool call: its command or input, and its output. */
export function toolMenu(input: unknown, output: string | undefined): MenuSpec {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const command = typeof i.command === 'string' ? i.command : null;
  return [
    command
      ? { icon: 'terminal', label: 'Copy command', onSelect: () => copyText(command, 'Command copied') }
      : { icon: 'copy', label: 'Copy input', onSelect: () => copyText(JSON.stringify(input, null, 2), 'Input copied') },
    output !== undefined && { icon: 'copy', label: 'Copy output', onSelect: () => copyText(output, 'Output copied') },
  ];
}

/** A task card or list row. */
export function taskMenu(task: Task): MenuSpec {
  const t = useTasks.getState();
  const userName = st().profile.displayName;
  const ws = st().workspaces.find((w) => w.id === task.workspaceId);
  const update = (b: Parameters<typeof t.update>[1]) => t.update(task.id, b);
  return [
    { icon: 'arrow-up-right', label: 'Open', onSelect: () => st().openTask(task.id, task.workspaceId) },
    'sep',
    {
      icon: 'arrow-right',
      label: 'Move to', submenu: TASK_STATUSES.map((s) => ({
        label: s.label, checked: s.id === task.status, disabled: s.id === task.status,
        onSelect: () => useTasks.getState().move(task.id, s.id, columnOf(useTasks.getState().tasks, s.id, task.id).length),
      })),
    },
    {
      icon: 'user',
      label: 'Assign to', submenu: [
        { label: `${userName} (you)`, checked: task.assignee === 'user', onSelect: () => update({ assignee: 'user' }) },
        ...t.agents.map((a) => ({ label: a.name, checked: task.assignee === a.id, onSelect: () => update({ assignee: a.id }) })),
        'sep',
        { label: 'Unassigned', checked: !task.assignee, onSelect: () => update({ assignee: null }) },
      ],
    },
    {
      icon: 'flag',
      label: 'Set priority', submenu: TASK_PRIORITIES.map((p) => ({
        label: p.label, checked: p.id === task.priority, onSelect: () => update({ priority: p.id }),
      })),
    },
    'sep',
    task.conversationId && { icon: 'hash', label: 'Open task channel', onSelect: () => st().openConversation(task.conversationId!) },
    task.conversationId && ws?.isGit && {
      icon: 'branch',
      label: 'View changes', onSelect: async () => { await st().openConversation(task.conversationId!); st().openDetails('changes', task.conversationId!); },
    },
    'sep',
    {
      icon: 'trash',
      label: 'Delete task', danger: true, onSelect: async () => {
        if (!confirm(`Delete the task "${task.title}"?`)) return;
        await useTasks.getState().remove(task.id);
      },
    },
  ];
}

/** A workspace icon in the workspace bar. */
export function workspaceMenu(ws: WorkspaceInfo): MenuSpec {
  return [
    { icon: 'sliders', label: 'Workspace settings', onSelect: async () => { await st().selectWorkspace(ws.id); st().openPanel({ kind: 'workspaceSettings' }); } },
    { icon: 'folder', label: 'Open in Finder', onSelect: () => api.revealWorkspace(ws.id) },
    ws.path === null
      ? { icon: 'folder', label: 'Choose its folder on this laptop…', onSelect: () => chooseWorkspaceFolder(ws) }
      : { icon: 'copy', label: 'Copy path', onSelect: () => copyText(ws.path!, 'Path copied') },
    'sep',
    {
      icon: 'trash',
      label: 'Remove workspace', danger: true, onSelect: async () => {
        const channels = st().conversations.filter((c) => c.kind === 'group' && c.workspaceId === ws.id).length;
        const what = channels ? ` and its ${channels} channel${channels === 1 ? '' : 's'} (with history)` : '';
        if (!confirm(`Delete workspace "${ws.name}"${what}? ${ws.path ? `The folder ${ws.path} and its branches stay on disk` : 'Its folders and branches stay on disk'}; the app's worktrees are removed.`)) return;
        await st().deleteWorkspace(ws.id);
      },
    },
  ];
}

/** An item in the Activity feed. */
export function activityMenu(item: ActivityItem): MenuSpec {
  const a = useActivity.getState();
  return [
    { icon: 'arrow-up-right', label: item.taskId ? 'Open the task' : 'Open in chat', onSelect: () => openActivityItem(item) },
    item.read
      ? { icon: 'unread', label: 'Mark as unread', onSelect: () => a.markUnread([item.id]) }
      : { icon: 'check-circle', label: 'Mark as read', onSelect: () => a.markRead([item.id]) },
  ];
}
