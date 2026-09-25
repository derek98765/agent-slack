import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskPriority, type TaskStatus } from 'shared';
import type { TaskBody } from '../api.ts';
import { useStore } from '../store.ts';
import { formatWhen, useTasks } from '../tasks.ts';
import { avatarText } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { ChannelLink, formatCost, StartError, TaskWork } from './TaskBits.tsx';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The right-hand panel: a new task's form, or an open task where every field saves as soon as it changes. */
export default function TaskDetail() {
  const open = useTasks((s) => s.open);
  const task = useTasks((s) => (s.open?.mode === 'edit' ? s.tasks.find((t) => t.id === (s.open as { id: string }).id) : undefined));
  if (!open) return null;
  if (open.mode === 'edit' && !task) return null;
  return <Panel key={open.mode === 'edit' ? open.id : `new-${open.status}`} task={task} initialStatus={open.mode === 'new' ? open.status : undefined} />;
}

function Panel({ task, initialStatus }: { task?: Task; initialStatus?: TaskStatus }) {
  const { agents, setOpen, create, update, remove } = useTasks();
  const { profile, workspaces, selectedWorkspaceId, openConversation, openDetails } = useStore();
  const ws = workspaces.find((w) => w.id === selectedWorkspaceId);
  const isNew = !task;

  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [editingDesc, setEditingDesc] = useState(isNew);
  const [branch, setBranch] = useState(task?.branch ?? '');
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? initialStatus ?? 'backlog');
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? 'medium');
  const [assignee, setAssignee] = useState<string | null>(task?.assignee ?? null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Another tab (or a move on the board) changed the task: show the new values.
  useEffect(() => {
    if (!task) return;
    setTitle(task.title); setBranch(task.branch ?? ''); setStatus(task.status); setPriority(task.priority);
    setAssignee(task.assignee);
    if (!editingDesc) setDescription(task.description);
  }, [task?.updatedAt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement).closest?.('input,textarea,select')) setOpen(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [setOpen]);

  const save = async (b: TaskBody) => {
    if (!task) return;
    setError(null);
    try { await update(task.id, b); } catch (e) { setError(errText(e)); }
  };
  const saveTitle = () => {
    if (!task) return;
    if (!title.trim()) { setTitle(task.title); return; }
    if (title.trim() !== task.title) void save({ title });
  };
  const saveBranch = () => { if (task && branch.trim() !== (task.branch ?? '')) void save({ branch: branch.trim() || null }); };
  const saveDescription = async () => {
    if (task && description !== task.description) {
      setError(null);
      try { await update(task.id, { description }); } catch (e) { setError(errText(e)); return; }
    }
    setEditingDesc(false);
  };
  const submit = async () => {
    setSaving(true); setError(null);
    try {
      const t = await create({ title, description, status, priority, assignee, branch: branch.trim() || null });
      setOpen({ mode: 'edit', id: t.id });
    } catch (e) { setError(errText(e)); }
    finally { setSaving(false); }
  };
  const del = async () => {
    if (!task || !confirm(`Delete the task "${task.title}"?`)) return;
    try { await remove(task.id); } catch (e) { setError(errText(e)); }
  };
  const viewChanges = async () => {
    if (!task?.conversationId) return;
    await openConversation(task.conversationId);
    openDetails('changes', task.conversationId);
  };

  const pick = <T,>(setter: (v: T) => void, key: keyof TaskBody) => (v: T) => { setter(v); if (task) void save({ [key]: v } as TaskBody); };

  return (
    <aside className="task-detail" aria-label={isNew ? 'New task' : 'Task details'}>
      <div className="flex items-center gap-2 px-4 h-[49px] shrink-0" style={{ borderBottom: '1px solid var(--line)' }}>
        <span className="font-black text-[17px]">{isNew ? 'New task' : 'Task'}</span>
        <button className="icon-btn ml-auto" onClick={() => setOpen(null)} aria-label="Close" title="Close"><Icon name="x" size={16} /></button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <input className="task-title-input" value={title} placeholder="Task title" aria-label="Title" autoFocus={isNew}
          onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (isNew) void submit(); else (e.target as HTMLInputElement).blur(); } }} />

        <div className="task-fields">
          <label>Status</label>
          <select className="field" value={status} onChange={(e) => pick(setStatus, 'status')(e.target.value as TaskStatus)} aria-label="Status">
            {TASK_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <label>Assignee</label>
          <select className="field" value={assignee ?? ''} onChange={(e) => pick(setAssignee, 'assignee')(e.target.value || null)} aria-label="Assignee">
            <option value="">Unassigned</option>
            <option value="user">{profile.displayName} (you)</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{avatarText(a) ? `${avatarText(a)} ` : ''}{a.name}</option>)}
          </select>
          <label>Priority</label>
          <select className="field" value={priority} onChange={(e) => pick(setPriority, 'priority')(e.target.value as TaskPriority)} aria-label="Priority">
            {TASK_PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          {(ws?.isGit || branch) && <>
            <label>Branch</label>
            <div>
              <input className="field font-mono text-[14px]" value={branch} placeholder="blank = from main" aria-label="Branch" spellCheck={false}
                onChange={(e) => setBranch(e.target.value)} onBlur={saveBranch}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
              <span className="block text-[13px] mt-1" style={{ color: 'var(--ink-muted)' }}>
                The branch agents work on. Blank means a fresh task/… branch is made from main when the card moves to In progress.
              </span>
            </div>
          </>}
          {!isNew && <>
            <label>Channel</label>
            <div className="pt-[9px] text-[14px] min-w-0">
              {task!.conversationId && task!.channel ? (
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <ChannelLink conversationId={task!.conversationId} className="min-w-0" />
                  {task!.channel.costUsd > 0 && <span style={{ color: 'var(--ink-muted)' }}>{formatCost(task!.channel.costUsd)} so far</span>}
                  <span className="ml-auto"><TaskWork task={task!} agents={agents} /></span>
                </div>
              ) : (
                <span style={{ color: 'var(--ink-muted)' }}>Made when the card moves to In progress; the PM picks the agents.</span>
              )}
            </div>
          </>}
        </div>

        {task && <StartError task={task} />}
        {task?.lastReport && (
          <div className="task-report"><span className="font-black">Latest report: </span>{task.lastReport}</div>
        )}
        {task?.conversationId && task.channel && (
          <div className="flex items-center gap-2 flex-wrap">
            {ws?.isGit && <button className="btn" onClick={() => void viewChanges()}>View changes</button>}
            {task.prUrl && <a className="btn" href={task.prUrl} target="_blank" rel="noreferrer">Open pull request ↗</a>}
          </div>
        )}

        <div>
          <div className="flex items-center mb-1">
            <span className="text-[14px] font-black">Description</span>
            {!isNew && !editingDesc && description.trim() && <button className="btn ml-auto" onClick={() => setEditingDesc(true)}>Edit</button>}
          </div>
          {editingDesc ? (
            <>
              <textarea className="field font-mono text-[14px]" rows={10} value={description} placeholder="Markdown: steps to reproduce, what done looks like…" aria-label="Description"
                onChange={(e) => setDescription(e.target.value)} />
              {!isNew && (
                <div className="flex gap-2 justify-end mt-2">
                  <button className="btn" onClick={() => { setDescription(task!.description); setEditingDesc(false); }}>Cancel</button>
                  <button className="btn primary" onClick={() => void saveDescription()}>Save</button>
                </div>
              )}
            </>
          ) : description.trim() ? (
            <div className="msg-body task-desc"><ReactMarkdown remarkPlugins={[remarkGfm]}>{description}</ReactMarkdown></div>
          ) : (
            <button className="task-desc-empty" onClick={() => setEditingDesc(true)}>Add a description…</button>
          )}
        </div>

        {error && <div className="text-[14px]" style={{ color: '#E01E5A' }} role="alert">{error}</div>}

        {isNew ? (
          <div className="flex gap-2 justify-end">
            <button className="btn" onClick={() => setOpen(null)}>Cancel</button>
            <button className="btn primary" disabled={!title.trim() || saving} onClick={() => void submit()}>Create task</button>
          </div>
        ) : (
          <div className="flex items-center gap-2 pt-2 text-[13px]" style={{ color: 'var(--ink-muted)', borderTop: '1px solid var(--line)' }}>
            <span>Created {formatWhen(task!.createdAt)} · updated {formatWhen(task!.updatedAt)}</span>
            <button className="btn danger ml-auto" onClick={() => void del()}>Delete</button>
          </div>
        )}
      </div>
    </aside>
  );
}
