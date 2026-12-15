import { useEffect, useState } from 'react';
import type { TodoBarInfo } from 'shared';
import { api } from '../api.ts';
import { ask, errText, promptText, tell } from '../dialog.tsx';
import { openSelectMenu } from '../menu.tsx';
import { useOnboarding } from '../onboarding.ts';
import { serverEventListeners, useStore } from '../store.ts';
import { todoBarText, startBody } from '../todoBar.ts';
import Icon from './Icon.tsx';
import { Button } from './ui/Controls.tsx';

/** The bars of these projects, kept up to date. */
function useTodoBars(ids: string[]): TodoBarInfo[] {
  const [bars, setBars] = useState<Record<string, TodoBarInfo>>({});
  const key = ids.join(' ');
  useEffect(() => {
    let on = true;
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const load = (id: string) => { api.todoBar(id).then((b) => { if (on) setBars((all) => ({ ...all, [id]: b })); }).catch(() => { /* kept until the next change */ }); };
    const all = key ? key.split(' ') : [];
    all.forEach(load);
    const onEvent: Parameters<typeof serverEventListeners.add>[0] = (e) => {
      const changed = e.type === 'todo.changed' ? all.filter((id) => id === e.workspaceId) : e.type === 'agents.changed' || e.type === 'data.reloaded' ? all : [];
      for (const id of changed) { clearTimeout(timers.get(id)); timers.set(id, setTimeout(() => load(id), 120)); }
    };
    serverEventListeners.add(onEvent);
    return () => { on = false; serverEventListeners.delete(onEvent); timers.forEach(clearTimeout); };
  }, [key]);
  return ids.flatMap((id) => bars[id] ?? []);
}

/** Start: one confirm with what is in the run and the most it may cost. */
async function startTodo(bar: TodoBarInfo, name: string): Promise<void> {
  if (bar.problem) return tell(bar.problem, "Can't start yet");
  const typed = await promptText({
    title: `Build ${bar.open === 1 ? 'this item' : `these ${bar.open} items`} in ${name}?`, body: startBody(bar), value: `$${bar.suggestedLimitUsd}`, placeholder: 'Limit in dollars, like $10', confirmLabel: 'Start',
  });
  if (typed === null) return;
  const limit = Number(typed.replace(/^\$/, ''));
  if (!(limit > 0) || limit > 1000) return tell('Type an amount above $0 and up to $1000, like 10.', 'Check the cost limit');
  try { await api.startTodo(bar.workspaceId, limit, bar.open); useOnboarding.getState().tipUsed('add_todo'); } catch (e) { await tell(errText(e), "Couldn't start"); }
}

async function stopTodo(id: string): Promise<void> {
  if (!await ask({ title: 'Stop building the TODO?', confirmLabel: 'Stop', danger: true,
    body: 'Everyone stops right away. Parts that are finished and checked are kept and ticked off. The other items stay open, and half-finished work stays in its own channel. The next Start takes them again.' })) return;
  try { await api.stopTodo(id); } catch (e) { void tell(errText(e)); }
}

/** One project's TODO: what is open and Start, or how far the team is and Stop (stage 54). */
function Bar({ bar, name, label }: { bar: TodoBarInfo; name: string; label: boolean }) {
  const [busy, setBusy] = useState(false);
  const show = useStore((s) => s.showInChat);
  const { run } = bar;
  const act = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const open = (id: string) => { show(id, null).catch((e: unknown) => void tell(errText(e))); };
  return (
    <div className="todo-bar" role="region" aria-label={`TODO of ${name}`}>
      {run && !['interrupted', 'elsewhere'].includes(run.state) ? <span className="agent-status-spinner text-accent" aria-hidden /> : <Icon name="list-ul" size={14} className="shrink-0" />}
      <span className="min-w-0 flex-1 truncate" aria-live="polite"><b>TODO{label && ` of ${name}`}</b> · <span className="num">{todoBarText(bar)}</span></span>
      {run?.needsYou && <Button appearance="link" className="shrink-0" onClick={() => open(run.needsYou!.id)}>#{run.needsYou.title} needs your answer</Button>}
      {run && !run.needsYou && <Button appearance="link" className="shrink-0" onClick={() => open(run.channelId)}>#{run.title}</Button>}
      {!run && <Button compact appearance="primary" disabled={busy} onClick={() => void act(() => startTodo(bar, name))}>Start</Button>}
      {run?.state === 'interrupted' && <Button compact appearance="primary" disabled={busy} onClick={() => void act(() => api.continueTodo(bar.workspaceId).catch((e) => tell(errText(e))))}>Continue</Button>}
      {run && run.state !== 'elsewhere' && <Button compact disabled={busy || run.state === 'stopping'} onClick={() => void act(() => stopTodo(bar.workspaceId))}>Stop</Button>}
    </div>
  );
}

/** Above the message box in a planning channel, and above the board for its shown projects: every running one, and Start
 *  (a menu when several projects have open items). */
export default function TodoBars({ projects, board = false }: { projects: { id: string; name: string }[]; board?: boolean }) {
  const bars = useTodoBars(projects.map((p) => p.id));
  const name = (b: TodoBarInfo) => projects.find((p) => p.id === b.workspaceId)?.name ?? '';
  const running = bars.filter((b) => b.run);
  const ready = bars.filter((b) => !b.run && b.open > 0);
  if (!running.length && !ready.length) return null;
  return (
    <div className={board ? 'todo-bars board' : 'todo-bars'}>
      {running.map((b) => <Bar key={b.workspaceId} bar={b} name={name(b)} label={projects.length > 1} />)}
      {ready.length === 1 && <Bar bar={ready[0]} name={name(ready[0])} label={projects.length > 1} />}
      {ready.length > 1 && (
        <div className="todo-bar" role="region" aria-label="TODO">
          <Icon name="list-ul" size={14} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate"><b>TODO</b> · <span className="num">{ready.reduce((n, b) => n + b.open, 0)} open in {ready.length} projects</span></span>
          <Button compact appearance="primary" aria-haspopup="menu" onClick={(e) => openSelectMenu(e.currentTarget, ready.map((b) => ({ icon: 'list-ul' as const, label: name(b), hint: `${b.open} open`, onSelect: () => startTodo(b, name(b)) })))}>
            Start<Icon name="chevron-down" size={12} className="inline -mt-0.5 ml-1" />
          </Button>
        </div>
      )}
    </div>
  );
}
