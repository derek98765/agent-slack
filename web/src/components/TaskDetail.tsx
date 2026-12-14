import { Button, TextArea, TextField } from './ui/Controls.tsx';
import { Checkbox } from './ui/Checkbox.tsx';
import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskPriority, type TaskStatus } from 'shared';
import type { TaskBody } from '../api.ts';
import { useStore } from '../store.ts';
import { formatWhen, useTasks } from '../tasks.ts';
import { archiveItem, deleteChannelAndTask } from '../menus.ts';
import Icon from './Icon.tsx';
import { CornerClose } from './Modal.tsx';
import Select from './Select.tsx';
import { ChannelLink, formatCost, StartError, TaskWork } from './TaskBits.tsx';
import { TodoMarkdown, TodoNotes } from './TodoBits.tsx';
import WsTag from './WsTag.tsx';
import { projectToStart, rememberProject } from '../lastProject.ts';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The right-hand panel: a new task's form, or an open task where every field saves as soon as it changes. */
export default function TaskDetail() {
  const current = useTasks((s) => s.open);
  // While the panel slides out (TaskPage), it keeps showing the task it had.
  const last = useRef(current);
  if (current) last.current = current;
  const open = current ?? last.current;
  const task = useTasks((s) => (open?.mode === 'edit' ? s.tasks.find((t) => t.id === open.id) : undefined));
  if (!open) return null;
  if (open.mode === 'edit' && !task) return null;
  return <Panel key={open.mode === 'edit' ? open.id : `new-${open.status}`} task={task} initialStatus={open.mode === 'new' ? open.status : undefined} />;
}

function Panel({ task, initialStatus }: { task?: Task; initialStatus?: TaskStatus }) {
  const { agents, setOpen, create, update } = useTasks();
  const { profile, workspaces, openConversation, openDetails, conversations } = useStore();
  const isNew = !task;
  // A task's own project (stage 47). A new one starts in the filter's project, else the last one used, else the first.
  const [newWsId, setNewWsId] = useState(() => {
    const all = useStore.getState().workspaces;
    const shown = all.filter((w) => useTasks.getState().filter?.includes(w.id));
    return projectToStart(shown.length ? shown : all, null, 'task');
  });
  const ws = workspaces.find((w) => w.id === (task ? task.workspaceId : newWsId));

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
    if (!ws) { setError('Choose a project: tasks belong to one.'); return; }
    setSaving(true); setError(null);
    try {
      const t = await create(ws.id, { title, description, status, priority, assignee, branch: branch.trim() || null });
      rememberProject(ws.id, 'task');
      setOpen({ mode: 'edit', id: t.id });
    } catch (e) { setError(errText(e)); }
    finally { setSaving(false); }
  };
  const del = () => { if (task) void deleteChannelAndTask(conversations.find((c) => c.id === task.conversationId), task); };
  const archive = () => { if (task) void archiveItem({ taskId: task.id }, `"${task.title}"`); };
  const viewChanges = async () => {
    if (!task?.conversationId) return;
    await openConversation(task.conversationId);
    openDetails('changes', task.conversationId);
  };

  const pick = <T,>(setter: (v: T) => void, key: keyof TaskBody) => (v: T) => { setter(v); if (task) void save({ [key]: v } as TaskBody); };

  return (
    <aside className="task-detail" aria-label={isNew ? 'New task' : 'Task details'}>
      <div className="corner-close-head flex items-center gap-2 px-4 h-[44px] shrink-0 border-b border-line">
        <span className="font-black text-lead">{isNew ? 'New task' : 'Task'}</span>
        <CornerClose onClose={() => setOpen(null)} />
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <TextField appearance="inline" className="task-title-input" value={title} placeholder="Task title" aria-label="Title" autoFocus={isNew}
          onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (isNew) void submit(); else (e.target as HTMLInputElement).blur(); } }} />

        <div className="task-fields">
          <label>Project</label>
          {isNew
            ? <Select aria-label="Project" value={newWsId ?? ''} onChange={setNewWsId} placeholder="Choose a project" options={workspaces.map((w) => ({ value: w.id, label: w.name }))} />
            : <div className="pt-2 min-w-0"><WsTag id={task!.workspaceId} /></div>}
          <label>Status</label>
          <Select aria-label="Status" value={status} onChange={(v) => pick(setStatus, 'status')(v as TaskStatus)}
            options={TASK_STATUSES.map((s) => ({ value: s.id, label: s.label }))} />
          <label>Waiting on you</label>
          <label className="task-check">
            <Checkbox checked={assignee === 'user'} aria-label="Waiting on you"
              onChange={(e) => pick(setAssignee, 'assignee')(e.target.checked ? 'user' : null)} />
            <span className="text-ui text-ink-muted">Flag it when {profile.displayName} has to do something next</span>
          </label>
          <label>Priority</label>
          <Select aria-label="Priority" value={priority} onChange={(v) => pick(setPriority, 'priority')(v as TaskPriority)}
            options={TASK_PRIORITIES.map((p) => ({ value: p.id, label: p.label }))} />
          {(ws?.isGit || branch) && <>
            <label>Branch</label>
            <div>
              <TextField className="font-mono text-ui" value={branch} placeholder="Use the task name" aria-label="Branch" spellCheck={false}
                onChange={(e) => setBranch(e.target.value)} onBlur={saveBranch}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
              <span className="block text-xs mt-1 text-ink-muted">
                A new task channel and its branch share a name. Leave this blank to use the task title.
              </span>
            </div>
          </>}
          {!isNew && <>
            <label>Channel</label>
            <div className="pt-2 text-ui min-w-0">
              {task!.conversationId && task!.channel ? (
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <ChannelLink conversationId={task!.conversationId} className="min-w-0" />
                  {task!.channel.costUsd > 0 && <span className="text-ink-muted">{formatCost(task!.channel.costUsd)} so far</span>}
                  <span className="ml-auto"><TaskWork task={task!} agents={agents} /></span>
                </div>
              ) : (
                <span className="text-ink-muted">Made when the card moves to In progress; the Manager picks the agents, who become its members.</span>
              )}
            </div>
          </>}
        </div>

        {task && <StartError task={task} />}
        {task?.lastReport && (
          <div className="task-update"><span className="task-update-label">Latest report</span>{task.lastReport}</div>
        )}
        {task?.conversationId && task.channel && (
          <div className="flex items-center gap-2 flex-wrap">
            {ws?.isGit && <Button onClick={() => void viewChanges()}>View changes</Button>}
            {task.prUrl && <a className="btn" href={task.prUrl} target="_blank" rel="noreferrer">Open pull request ↗</a>}
          </div>
        )}

        <div>
          <div className="flex items-center mb-1">
            <span className="text-ui font-black">Description</span>
            {!isNew && !editingDesc && description.trim() && <Button className="ml-auto" onClick={() => setEditingDesc(true)}>Edit</Button>}
          </div>
          {editingDesc ? (
            <>
              <TextArea className="font-mono text-ui" rows={10} value={description} placeholder="Markdown: steps to reproduce, what done looks like…" aria-label="Description"
                onChange={(e) => setDescription(e.target.value)} />
              {!isNew && (
                <div className="flex gap-2 justify-end mt-2">
                  <Button onClick={() => { setDescription(task!.description); setEditingDesc(false); }}>Cancel</Button>
                  <Button appearance="primary" onClick={() => void saveDescription()}>Save</Button>
                </div>
              )}
            </>
          ) : description.trim() ? (
            <div className="msg-body task-desc">{task?.todoId ? <TodoMarkdown>{description}</TodoMarkdown> : <ReactMarkdown remarkPlugins={[remarkGfm]}>{description}</ReactMarkdown>}</div>
          ) : (
            <Button appearance="plain" className="task-desc-empty" onClick={() => setEditingDesc(true)}>Add a description…</Button>
          )}
        </div>

        {task && <TodoNotes task={task} />}

        {error && <div className="text-ui text-danger" role="alert">{error}</div>}

        {isNew ? (
          <div className="flex gap-2 justify-end">
            <Button onClick={() => setOpen(null)}>Cancel</Button>
            <Button appearance="primary" disabled={!title.trim() || !ws || saving} onClick={() => void submit()}>Create task</Button>
          </div>
        ) : (
          <div className="flex items-center gap-2 pt-2 text-xs text-ink-muted border-t border-line">
            <span>Created {formatWhen(task!.createdAt)} · updated {formatWhen(task!.updatedAt)}</span>
            <Button className="ml-auto shrink-0" onClick={archive} data-tip={task!.conversationId ? 'Archives its channel too' : undefined}><Icon name="archive" size={12} className="inline -mt-0.5 mr-1" />Archive</Button>
            <Button appearance="danger" className="shrink-0" onClick={del} data-tip={task!.conversationId ? 'Deletes its channel too' : undefined}>Delete</Button>
          </div>
        )}
      </div>
    </aside>
  );
}
