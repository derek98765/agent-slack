import { useEffect, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Task, TodoDetail, TodoInfo, WorkspaceInfo } from 'shared';
import { api } from '../api.ts';
import { ask, askWithCheckbox, errText, tell } from '../dialog.tsx';
import { cleanItems, openSelectMenu, useMenu, type MenuSpec } from '../menu.tsx';
import { useStore } from '../store.ts';
import { todoOffer, todoProblems, useTasks } from '../tasks.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { Button } from './ui/Controls.tsx';

/** The home folder reads as ~. */
const short = (path: string) => path.replace(/^\/Users\/[^/]+(?=\/)/, '~');

/** Asks, then moves a project's TODO.md into the app's data, or merges it into the one there. Nothing moves without it. */
export async function moveTodoFile(todo: TodoInfo, name: string): Promise<void> {
  const access = useTasks.getState().todoAccess;
  const merge = todo.place === 'both';
  const blocked = access ? [
    access.claude === 'missing' && { tool: 'Claude Code', where: `permissions.additionalDirectories in ${short(access.claudeFile)}` },
    access.codex === 'missing' && { tool: 'Codex', where: `writable_roots under [sandbox_workspace_write] in ${short(access.codexFile)}` },
  ].filter((x) => !!x) : [];
  const tools = blocked.map((b) => b.tool).join(' and ');
  const answer = await askWithCheckbox({
    title: merge ? `Merge ${name}'s two TODO.md files?` : `Move ${name}'s TODO.md?`,
    body: [
      merge
        ? "This laptop's TODO.md and the one in the app's data become one list. Items in both stay once, everything else is kept, and both files are backed up first."
        : "The file moves into the app's data, so it goes with you to your other laptop. A backup is kept.",
      'A link named TODO.md stays in the project folder, so you open it as before.',
      todo.tracked ? "It is committed to git, so git will show it as changed." : '',
      ...(blocked.length ? [
        `${tools} can read the moved file but can't edit it until its folder is allowed. Tick the box to add ${short(access!.folder)} to:`,
        ...blocked.map((b) => `${b.tool}: ${b.where}`),
      ] : []),
    ].filter(Boolean).join('\n\n'),
    confirmLabel: merge ? 'Merge' : 'Move',
    ...(blocked.length ? { checkbox: { label: `Let ${tools} edit it there` } } : {}),
  });
  if (!answer) return;
  try {
    const { problems } = await api.moveTodo(todo.workspaceId, answer.checked);
    await useTasks.getState().load({ quiet: true });
    if (problems.length) await tell(`TODO.md was moved, but a setting could not be changed.\n\n${problems.join('\n\n')}\n\nAdd ${access!.folder} there yourself.`);
    else useMenu.getState().showToast(merge ? 'TODO.md files merged' : 'TODO.md moved');
  } catch (e) { void tell(errText(e)); }
}

/** Has the Manager clean the TODO up, in the project's #general, and goes there to follow it. */
export async function cleanUpTodo(todo: TodoInfo): Promise<void> {
  try {
    const { conversationId } = await api.askTodoCleanup(todo.workspaceId);
    await useStore.getState().openConversation(conversationId);
  } catch (e) { void tell(errText(e)); }
}

/** Above the board: one offer at a time about a shown project's TODO.md. */
export function TodoOffer({ shown }: { shown: WorkspaceInfo[] }) {
  const { todos, loaded, agents } = useTasks();
  const [busy, setBusy] = useState(false);
  const offer = loaded ? todoOffer(todos, shown.map((w) => w.id)) : null;
  if (!offer) return null;
  const { kind, todo } = offer;
  const name = shown.find((w) => w.id === todo.workspaceId)!.name;
  const manager = agents.find((a) => a.admin);
  const act = async () => {
    setBusy(true);
    try { await (kind === 'move' ? moveTodoFile(todo, name) : cleanUpTodo(todo)); } finally { setBusy(false); }
  };
  const dismiss = () => { api.dismissTodoOffer(todo.workspaceId, kind).catch((e) => tell(errText(e))); };
  return (
    <div className="hint-box todo-offer" role="region" aria-label={`TODO.md of ${name}`}>
      {kind === 'cleanup' && manager ? <AgentAvatar agent={manager} size={29} badge={false} className="msg-avatar shrink-0" /> : <Icon name="file-text" size={18} className="shrink-0" />}
      <p className="min-w-0 flex-1">
        {kind === 'cleanup'
          ? <><b>{manager?.name ?? 'The Manager'}:</b> {name} has {todo.open} open items. I can merge the ones that ask for the same thing and put related work together. Nothing gets lost.</>
          : todo.place === 'both'
            ? <>This laptop&apos;s TODO.md for <b>{name}</b> isn&apos;t the one in the app. Merge them to keep one list.</>
            : <><b>{name}</b> keeps its TODO.md in the project folder. Move it into the app&apos;s data to have it on your other laptop too. A link stays in the folder.</>}
      </p>
      <Button onClick={dismiss}>Not now</Button>
      <Button appearance="accent" disabled={busy} onClick={() => void act()}>{kind === 'cleanup' ? 'Clean up' : todo.place === 'both' ? 'Merge…' : 'Move…'}</Button>
    </div>
  );
}

/** The file is gone for good: its cards become plain cards. */
async function keepCards(todo: TodoInfo, name: string): Promise<void> {
  const ok = await ask({
    title: `Keep ${name}'s cards without TODO.md?`, confirmLabel: 'Keep cards',
    body: `The ${todo.total} ${todo.total === 1 ? 'card stays' : 'cards stay'} on the board and can be changed again, but no longer ${todo.total === 1 ? 'stands' : 'stand'} for rows in a file. If the file comes back, its rows show as new cards.`,
  });
  if (!ok) return;
  try { await api.detachTodo(todo.workspaceId); await useTasks.getState().load(); } catch (e) { void tell(errText(e)); }
}

/** Above the board: a shown project's TODO.md can't be found or read, so its cards can't be changed. */
export function TodoProblems({ shown }: { shown: WorkspaceInfo[] }) {
  const todos = useTasks((s) => s.todos);
  return todoProblems(todos, shown.map((w) => w.id)).map((t) => {
    const name = shown.find((w) => w.id === t.workspaceId)!.name;
    return (
      <div key={t.workspaceId} className="hint-box todo-offer" role={t.place === 'elsewhere' ? 'note' : 'alert'}>
        <Icon name={t.place === 'elsewhere' ? 'info' : 'warning'} size={18} className="shrink-0" />
        <p className="min-w-0 flex-1 wrap-any">
          <b>{t.error}</b> {t.place === 'elsewhere'
            ? t.moved
              ? <>You can read its cards here. The file comes with the next sync, and then you can change them too.</>
              : <>You can read its cards here, but not change them. To use the list on both laptops, open Tasks on the other one, press TODO.md and choose “Move into the app&apos;s data…”. It comes over with the next sync.{t.ownFile && <> This laptop&apos;s own TODO.md stays as it is until then.</>}</>
            : t.place === 'missing'
              ? <>Its cards stay on the board, but changes to them can&apos;t be saved. Put the file back at {short(t.file)}.</>
              : <>Changes to its cards can&apos;t be saved until the file is right again: {short(t.file)}.</>}
        </p>
        {t.canDetach && <Button onClick={() => void keepCards(t, name)}>Keep cards without it…</Button>}
      </div>
    );
  });
}

const placeHint = (t: TodoInfo) => (t.error ? t.place === 'missing' ? "Can't be found" : "Can't be read" : `${t.open} open · ${t.place === 'project' ? t.tracked ? 'in the project, committed to git' : 'in the project folder' : "in the app's data"}`);

function todoItems(t: TodoInfo, name: string): MenuSpec {
  return [
    !t.error && { icon: 'list-ul', label: 'Clean up', hint: 'The Manager merges duplicates and puts the open items in order', disabled: !t.open, onSelect: () => cleanUpTodo(t) },
    !t.error && !t.foreign && t.place !== 'app' && {
      icon: 'folder', label: t.place === 'both' ? "Merge with the app's…" : "Move into the app's data…", hint: t.tracked ? 'It is committed to git, so it stays here unless you move it' : 'A link stays in the project folder',
      onSelect: () => moveTodoFile(t, name),
    },
    { icon: 'copy', label: 'Copy path', hint: placeHint(t), onSelect: async () => { await navigator.clipboard.writeText(t.file); useMenu.getState().showToast('Path copied'); } },
  ];
}

/** Next to the project filter: what can be done with the shown projects' TODO.md files. */
export function TodoMenuButton({ shown }: { shown: WorkspaceInfo[] }) {
  const todos = useTasks((s) => s.todos);
  const mine = shown.flatMap((w) => { const t = todos.find((x) => x.workspaceId === w.id); return t && t.place !== 'elsewhere' ? [{ t, name: w.name }] : []; });
  if (!mine.length) return null;
  return (
    <Button className="h-9!" aria-haspopup="menu" onClick={(e) => openSelectMenu(e.currentTarget, mine.length === 1 ? todoItems(mine[0].t, mine[0].name)
      : mine.map(({ t, name }) => ({ icon: 'file-text' as const, label: name, hint: placeHint(t), submenu: cleanItems(todoItems(t, name)) })))}>
      <Icon name="file-text" size={14} className="inline -mt-0.5 mr-1.5" />TODO.md<Icon name="chevron-down" size={12} className="inline -mt-0.5 ml-1.5" />
    </Button>
  );
}

/** Markdown from TODO.md. Its links to headings point into that file, not into the app, so they are plain words. */
const components: Components = { a: ({ href, children }) => (href?.startsWith('#') ? <>{children}</> : <a href={href} target="_blank" rel="noreferrer">{children}</a>) };
export const TodoMarkdown = ({ children }: { children: string }) => <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{children}</ReactMarkdown>;

/** In the task panel: what TODO.md holds about the card that the form doesn't edit. */
export function TodoNotes({ task }: { task: Task }) {
  const [detail, setDetail] = useState<TodoDetail | null>(null);
  // The Solution and notes can change in the file without the card changing; every reload of the board gives a new list.
  const todos = useTasks((s) => s.todos);
  useEffect(() => {
    let on = true;
    if (task.todoId) api.todoDetail(task.id).then((d) => { if (on) setDetail(d); }).catch(() => { /* the card itself still shows */ });
    else setDetail(null);
    return () => { on = false; };
  }, [task.id, task.todoId, task.updatedAt, todos]);
  if (!detail) return null;
  const block = (label: string, text: string, key: string): ReactNode => (
    <div key={key}>
      <div className="text-ui font-black mb-1">{label}</div>
      <div className="msg-body task-desc"><TodoMarkdown>{text}</TodoMarkdown></div>
    </div>
  );
  return (
    <>
      {detail.solution && block('Solution', detail.solution, 'solution')}
      {detail.notes.filter((n) => n.text).map((n) => block(n.heading, n.text, n.heading))}
      {detail.section && <p className="text-xs text-ink-muted">In TODO.md, under “{detail.section}”.</p>}
    </>
  );
}
