import { adminBlocker, AGENT_STATUSES, canWrite, isDiscussionChannel, TASK_PRIORITIES, TASK_STATUSES, type ActivityItem, type Agent, type AgentStatus, type ConversationWithMembers, type Message, type Task, type WorkspaceInfo } from 'shared';
import { useActivity } from './activity.ts';
import { api, FolderMissingError } from './api.ts';
import { composer } from './composer.ts';
import { openActivityItem, opensTask } from './notify.ts';
import { copyText, useMenu, type MenuSpec } from './menu.tsx';
import { ask, askWithCheckbox, choose, errText, promptText, tell } from './dialog.tsx';
import { linkTo } from './nav.ts';
import { localFileUrl, useViewer } from './files.ts';
import { isAgentWorking, isWorking, useStore, type Panel } from './store.ts';
import { chooseWorkspaceFolder } from './components/LaptopBanners.tsx';
import { columnOf, useTasks } from './tasks.ts';
import { canStartReview, learnFromSession, queueSessionReviews, reviewState } from './sessionReview.ts';

const st = () => useStore.getState();

/** Every item in these menus is built from what the app can already do; destructive ones still ask to confirm. */

function readItems(conversationId: string): MenuSpec {
  const unread = (st().unread[conversationId] ?? 0) > 0;
  return [unread
    ? { icon: 'check-circle', label: 'Mark as read', onSelect: () => st().markRead(conversationId) }
    : { icon: 'unread', label: 'Mark as unread', onSelect: () => st().markUnread(conversationId) }];
}

/** The admin can't be deleted (or go on vacation) until the badge moves to someone else. */
export const permanent = (agent: Pick<Agent, 'admin'>) => !!agent.admin;

/** What the Change admin modal says will happen. An agent that can edit files or run commands gets a second line:
 *  in channels the admin only reads. */
export function adminChangeNote(agent: Agent, current: Agent | undefined): string[] {
  const lines = [current
    ? `${current.name} will leave every channel, and ${agent.name} will join all of them to run the work. Messages already sent stay where they are.`
    : `${agent.name} will join every channel to run the work. Messages already sent stay where they are.`];
  if (canWrite(agent)) lines.push(`As Manager, ${agent.name} only reads and hands out work in channels, so it won't edit files or run commands there. In its DM it keeps its usual permissions.`);
  return lines;
}

export const dmOf = (agentId: string) => st().conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === agentId);

/** "unmerged work" in a confirm, when the channel's branch has commits (or changes) that aren't in main. */
async function unmergedNote(conversationId: string | null | undefined): Promise<string> {
  if (!conversationId) return '';
  try {
    const b = await api.branchState(conversationId);
    return b.git && (b.merged === false || b.dirty) ? `\n\n${b.branch} has work that isn't merged${b.dirty ? ' (or uncommitted changes)' : ''}.` : '';
  } catch { return ''; }
}

type ArchiveTarget = { conversationId?: string; taskId?: string };

/** Confirms the archive and any interruption, then starts a requested review after it succeeds. */
export async function archiveItem(target: ArchiveTarget, name: string): Promise<void> {
  const task = target.taskId ? useTasks.getState().tasks.find((item) => item.id === target.taskId) : undefined;
  const conversationId = target.conversationId ?? task?.conversationId ?? undefined;
  const conversation = st().conversations.find((item) => item.id === conversationId);
  if (conversation?.isMain) return;
  try {
    const [unmerged, review] = await Promise.all([
      unmergedNote(conversationId),
      conversationId ? reviewState(conversationId) : null,
    ]);
    const working = !!conversationId && isWorking(st(), conversationId);
    const withCard = !!conversation?.taskId || !!target.taskId || !!task;
    const list = conversation?.workspaceId ? 'Work list' : 'Chat list';
    // A channel and its card are one thing: archiving either archives both, so the question says so plainly.
    const effect = conversationId && withCard
      ? `This channel and its task card go together: archiving one archives the other. Both leave the ${list} and the board; the channel's history is kept, read-only.`
      : conversationId
        ? `It leaves the ${list}; its history is kept, read-only.`
        : 'It leaves the board.';
    const reviewNote = review?.status === 'reviewed' ? 'This session has already been reviewed.'
      : review?.status === 'running' ? 'A session review is already in progress.' : '';
    const caution = working ? 'Agents are still working. Archiving stops their turns and cancels queued work.' : '';
    const answer = await askWithCheckbox({
      title: conversationId && withCard ? `Archive ${name} and its ${target.conversationId ? 'task card' : 'channel'}?` : `Archive ${name}?`,
      body: [effect, unmerged.trim(), caution, reviewNote].filter(Boolean).join('\n\n'),
      confirmLabel: working ? 'Stop and archive' : 'Archive',
      danger: working,
      ...(canStartReview(review) ? { checkbox: { label: 'Learn from this session', checked: true } } : {}),
    });
    if (!answer) return;
    const r = await st().archive(target, working);
    const undoTarget = r.conversation?.id ? { conversationId: r.conversation.id } : target;
    const undo = { label: 'Undo', run: async () => {
      await st().unarchive(undoTarget);
      useMenu.getState().showToast(`Unarchived ${name}`);
    } };
    useMenu.getState().showToast(r.warning ? `Archived ${name}. ${r.warning}` : `Archived ${name}`, undo);
    if (answer.checked && r.conversation?.id) await queueSessionReviews([r.conversation.id]);
  } catch (e) { void tell(errText(e), 'Could not archive'); }
}

/** Deletes a channel and its card together, warning first when the branch has unmerged work. */
export async function deleteChannelAndTask(conv: ConversationWithMembers | undefined, task: Pick<Task, 'id' | 'title'> | null): Promise<void> {
  const what = conv && task ? `#${conv.title} and its task card` : conv ? `#${conv.title}` : `the task "${task!.title}"`;
  const extra = conv ? ', with its history,' : '';
  const kept = conv && !conv.branch ? 'The agents themselves are kept.' : 'The agents themselves are kept, and so is the git branch.';
  // The whole row, so text in it that a card doesn't show (its solution) counts too.
  const rowNow = async () => (task ? (await api.todoDetail(task.id).catch(() => null))?.row ?? null : null);
  const askedRow = await rowNow();
  const row = askedRow !== null ? ' Its row in TODO.md is removed too.' : '';
  const ok = await ask({ title: `Delete ${conv ? `#${conv.title}` : 'this task'}?`, danger: true, confirmLabel: 'Delete',
    body: `This deletes ${what}${extra} for good.${row} ${kept}${await unmergedNote(conv?.id)}` });
  if (!ok) return;
  // TODO.md can get new text while the question is open: that text was never on screen.
  const nowRow = await rowNow();
  if (askedRow !== null && nowRow !== null && nowRow !== askedRow) {
    void tell(`"${task!.title}" changed in TODO.md while you were deciding, so it was not deleted. Look at the new text first.`, 'Not deleted');
    return;
  }
  try {
    if (conv) await st().deleteChannel(conv.id);
    else await useTasks.getState().remove(task!.id);
  } catch (e) { void tell(errText(e)); }
}

async function renameChannel(conv: ConversationWithMembers): Promise<void> {
  const title = await promptText({ title: `Rename #${conv.title}`, value: conv.title, confirmLabel: 'Rename',
    body: conv.taskId ? 'Its task card and branch keep their names.' : undefined });
  if (!title || title === conv.title) return;
  try { await st().updateLimits(conv.id, { title }); } catch (e) { void tell(errText(e)); }
}

/** "Make this a task": a discussion gets its card and a branch in the same channel. */
async function makeTask(conv: ConversationWithMembers): Promise<void> {
  if (!(await ask({ title: `Make #${conv.title} a task?`, confirmLabel: 'Make it a task', body: 'It gets a card in In progress and a branch, and switches to Build mode.' }))) return;
  try {
    const r = await api.makeTask(conv.id);
    await st().refresh();
    useMenu.getState().showToast(`#${conv.title} is a task now: ${r.task.title}`);
  } catch (e) { void tell(errText(e)); }
}

/** The confirms shared with the agent and workspace settings pages. */
export const confirmDeleteAgent = (agent: Pick<Agent, 'name'>) => ask({ title: `Delete ${agent.name}?`, danger: true, confirmLabel: 'Delete agent',
  body: `${agent.name} and its chat history are deleted for good. Its MEMORY.md stays on disk.` });
export const confirmClearDm = (name: string) => ask({ title: `Clear history with ${name}?`, danger: true, confirmLabel: 'Clear history',
  body: 'Every message in this DM is deleted. The agent starts a fresh session next time; MEMORY.md is kept.' });
export const confirmDeleteWorkspace = (ws: Pick<WorkspaceInfo, 'name' | 'path'> & { missing?: boolean }, what: string) => ask({ title: `Remove ${ws.name}?`, danger: true, confirmLabel: 'Remove project',
  body: `This deletes the project${what}. ${ws.missing ? 'Nothing on disk is deleted' : ws.path ? `The folder ${ws.path} and its branches stay on disk` : 'Its folders and branches stay on disk'}; the app's worktrees are removed.` });

/** Removes the workspace after the confirm that says channels and history go. The folder itself is never touched. */
export async function removeWorkspace(ws: WorkspaceInfo): Promise<boolean> {
  const channels = st().conversations.filter((c) => c.kind === 'group' && c.workspaceId === ws.id).length;
  const what = channels ? ` and its ${channels} channel${channels === 1 ? '' : 's'} (with history)` : '';
  if (!(await confirmDeleteWorkspace(ws, what))) return false;
  await st().deleteWorkspace(ws.id);
  return true;
}

/** The workspace's saved folder was moved or deleted: ask for its new location or to remove the workspace.
 *  Resolves to true once a new folder is saved. False when the user cancelled or removed the workspace. */
export async function resolveMissingFolder(ws: WorkspaceInfo): Promise<boolean> {
  const done = (fixed: boolean) => { if (!fixed) st().dismissMissing(ws); return fixed; }; // a cancelled prompt hides the banner too
  for (;;) {
    const pick = await choose({
      title: `${ws.name}'s folder is missing`,
      body: `${ws.name} is saved at ${ws.path}, but that folder was moved or deleted.\n\nChoose its new location, or remove the project from the app (the folder is never deleted).`,
      choices: [{ value: 'choose', label: 'Choose new location…' }, { value: 'remove', label: 'Remove project', danger: true }],
    });
    if (pick === 'choose') {
      try { if (await chooseWorkspaceFolder(ws, `Where is ${ws.name} now?`)) return done(true); } catch (e) { await tell(errText(e), "Couldn't use that folder"); }
    } else if (pick === 'remove') {
      try { if (await removeWorkspace(ws)) return done(false); } catch (e) { await tell(errText(e)); }
    } else return done(false);
  }
}

/** Opens the workspace folder in Finder; a moved folder gets the prompt, then Finder opens at the new place. */
export async function revealWorkspace(ws: WorkspaceInfo): Promise<void> {
  try { await api.revealWorkspace(ws.id); } catch (e) {
    if (!(e instanceof FolderMissingError)) throw e;
    if (await resolveMissingFolder(ws)) await api.revealWorkspace(ws.id);
  }
}

async function deleteAgent(agent: Agent): Promise<void> {
  if (!(await confirmDeleteAgent(agent))) return;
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

/** An agent: a sidebar DM row, an avatar or name on a message, an @mention, or a card on the Agents page
 *  (`card`: no chat there, so nothing that acts on the DM's messages). */
export function agentMenu(agent: Agent, { card = false } = {}): MenuSpec {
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
    dm && { icon: 'wrench', label: 'Edit settings', onSelect: () => st().openDetails('about', dm.id) },
    !card && dm && { icon: 'list-ul', label: 'Learn from this session', onSelect: () => learnFromSession(dm.id) },
    canMention && { icon: 'at', label: `Mention in #${active!.title}`, onSelect: () => composer.mention?.(agent.name) },
    // The Manager can't go on vacation, so there is no status to pick.
    !agent.admin && {
      icon: 'smile', label: 'Status', submenu: AGENT_STATUSES.map((s) => ({
        label: s.emoji ? `${s.label} ${s.emoji}` : s.label, hint: s.hint,
        checked: (agent.status ?? 'working') === s.id,
        onSelect: () => setStatus(agent, s.id),
      })),
    },
    // The admin gets neither row: the badge moves from another agent's menu, and it can't be deleted.
    !agent.admin && { icon: 'crown', label: 'Set as Manager', disabled: !!adminBlocker(agent), hint: adminBlocker(agent) ?? undefined, onSelect: () => st().openPanel({ kind: 'admin', agentId: agent.id }) },
    'sep',
    ...(!card && dm ? readItems(dm.id) : []),
    { icon: 'copy', label: 'Copy name', onSelect: () => copyText(agent.name, 'Name copied') },
    !permanent(agent) && 'sep',
    !permanent(agent) && { icon: 'trash', label: 'Delete agent', danger: true, onSelect: () => deleteAgent(agent) },
  ];
}

/** A channel row in the sidebar. An archived channel (opened from an old link or search) only offers what makes sense
 *  read-only: there is no way back to the sidebar (stage 47). */
export function channelMenu(conv: ConversationWithMembers): MenuSpec {
  const task = conv.taskId ? { id: conv.taskId, title: conv.title } : null;
  if (conv.archivedAt) {
    return [
      { icon: 'arrow-up-right', label: 'Open', onSelect: () => st().openConversation(conv.id) },
      { icon: 'list-ul', label: 'Learn from this session', onSelect: () => learnFromSession(conv.id) },
      'sep',
      !conv.isMain && { icon: 'trash', label: 'Delete channel', danger: true, onSelect: () => deleteChannelAndTask(conv, task) },
    ];
  }
  return [
    { icon: 'arrow-up-right', label: 'Open', onSelect: () => st().openConversation(conv.id) },
    !conv.isMain && conv.taskId && conv.workspaceId && { icon: 'task', label: 'Open task', onSelect: () => st().openTask(conv.taskId!, conv.workspaceId!) },
    // A channel with no project has no board for a card (stage 48).
    isDiscussionChannel(conv) && !!conv.workspaceId && { icon: 'task', label: 'Make this a task', hint: 'Adds a card and a branch; agents can work here', onSelect: () => makeTask(conv) },
    'sep',
    ...readItems(conv.id),
    { icon: 'info', label: 'Details', onSelect: () => st().openDetails('about', conv.id) },
    { icon: 'list-ul', label: 'Learn from this session', onSelect: () => learnFromSession(conv.id) },
    !conv.isMain && { icon: 'edit', label: 'Rename', onSelect: () => renameChannel(conv) },
    'sep',
    { icon: 'copy', label: 'Copy name', onSelect: () => copyText(`#${conv.title}`, 'Name copied') },
    { icon: 'link', label: 'Copy link', onSelect: () => copyText(linkTo(conv.id), 'Link copied') },
    'sep',
    !conv.isMain && { icon: 'archive', label: 'Archive', hint: conv.taskId ? 'Its task card is archived too' : undefined, onSelect: () => archiveItem({ conversationId: conv.id }, `#${conv.title}`) },
    {
      icon: 'eraser',
      label: isWorking(st(), conv.id) ? 'Clear history (agents are working)' : 'Clear history', danger: true, disabled: isWorking(st(), conv.id), onSelect: async () => {
        if (!(await ask({ title: `Clear history in #${conv.title}?`, danger: true, confirmLabel: 'Clear history',
          body: 'Every message in the channel is deleted. The agents start fresh sessions next time; their MEMORY.md is kept.' }))) return;
        await st().clearHistory(conv.id);
      },
    },
    !conv.isMain && { icon: 'trash', label: 'Delete channel', danger: true, onSelect: () => deleteChannelAndTask(conv, task) },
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

/** A message's right-click menu. `selection` is the text selected in it (Copy selection comes first). The rest of its
 *  actions are in its hover bar (MessageActions.tsx). */
export function messageMenu(text: string, selection: string): MenuSpec {
  return [
    selection && { icon: 'copy', label: 'Copy selection', onSelect: () => copyText(selection) },
    selection && 'sep',
    text && { icon: 'type', label: 'Copy text', onSelect: () => copyText(text, 'Text copied') },
    composer.quote && text && { icon: 'reply', label: 'Reply with quote', onSelect: () => composer.quote?.(selection || text) },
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
    { icon: 'copy', label: 'Copy image', onSelect: () => copyImage(src).catch((e) => tell(errText(e), "Couldn't copy the image")) },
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
      icon: 'user', label: 'Waiting on you', checked: task.assignee === 'user', toggle: true, hint: `Flag it when ${userName} has to do something next`,
      onSelect: () => update({ assignee: task.assignee === 'user' ? null : 'user' }),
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
    { icon: 'archive', label: 'Archive', hint: task.conversationId ? 'Its channel is archived too' : undefined, onSelect: () => archiveItem({ taskId: task.id }, `"${task.title}"`) },
    {
      icon: 'trash', label: 'Delete task', danger: true, hint: task.conversationId ? 'Its channel is deleted too' : undefined,
      onSelect: () => deleteChannelAndTask(st().conversations.find((c) => c.id === task.conversationId), task),
    },
  ];
}

/** Opens the Tasks board filtered to one project (stage 47): a project's Open board. */
export function openProjectBoard(id: string): void {
  useTasks.getState().setFilter([id]);
  st().setView('task');
}

/** A project's row in the sidebar: its ⋯ and its right-click menu. Settings and Team memory open for this project. */
export function projectMenu(ws: WorkspaceInfo): MenuSpec {
  const open = (panel: Panel) => st().leaveEditor(() => st().openPanel(panel));
  return [
    { icon: 'gear', label: 'Project settings', onSelect: () => open({ kind: 'workspaceSettings', workspaceId: ws.id }) },
    { icon: 'file-text', label: 'Team memory', onSelect: () => open({ kind: 'workspaceSettings', workspaceId: ws.id, section: 'memory' }) },
    { icon: 'task', label: 'Open board', onSelect: () => st().leaveEditor(() => void openProjectBoard(ws.id)) },
    { icon: 'hash', label: 'Create channel', onSelect: () => open({ kind: 'newChannel', workspaceId: ws.id }) },
    { icon: 'chart', label: 'Usage', onSelect: () => open({ kind: 'workspaceSettings', workspaceId: ws.id, section: 'usage' }) },
    'sep',
    { icon: 'folder', label: 'Open in Finder', onSelect: () => revealWorkspace(ws) },
    ws.path === null
      ? { icon: 'folder', label: 'Choose its folder on this laptop…', onSelect: () => chooseWorkspaceFolder(ws) }
      : ws.missing
      ? { icon: 'folder', label: 'Folder missing: fix it…', onSelect: () => resolveMissingFolder(ws) }
      : { icon: 'copy', label: 'Copy path', onSelect: () => copyText(ws.path!, 'Path copied') },
    'sep',
    {
      icon: 'trash',
      label: 'Remove project', danger: true, onSelect: async () => { await removeWorkspace(ws); },
    },
  ];
}

/** An item in the Activity feed. */
export function activityMenu(item: ActivityItem): MenuSpec {
  const a = useActivity.getState();
  return [
    { icon: 'arrow-up-right', label: opensTask(item) ? 'Open the task' : 'Open in chat', onSelect: () => openActivityItem(item) },
    item.read
      ? { icon: 'unread', label: 'Mark as unread', onSelect: () => a.markUnread([item.id]) }
      : { icon: 'check-circle', label: 'Mark as read', onSelect: () => a.markRead([item.id]) },
  ];
}
