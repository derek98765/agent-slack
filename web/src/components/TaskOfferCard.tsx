import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { isProjectPlanningChannel, type ConversationWithMembers, type ServerEvent, type TaskOfferBlock, type WorkspaceInfo } from 'shared';
import { api } from '../api.ts';
import { ensureProjectFolder } from '../dmProject.ts';
import { TIP_TEXT, useOnboarding } from '../onboarding.ts';
import { isWorking, serverEventListeners, useStore } from '../store.ts';
import Icon from './Icon.tsx';
import Select from './Select.tsx';
import { Button, Pill } from './ui/Controls.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

const ADD_PROJECT = 'add-project';
/** A brief longer than this shows its first lines, with the rest behind "Show the whole brief". */
const isLong = (brief: string) => brief.length > 420 || brief.split('\n').length > 7;

/** A task an agent suggests instead of starting it (stage 52): the brief its channel would get, Start as task, and, in an
 *  agent's DM, Do it here under it; in a work channel, Queue it here next to it. With No project it asks for one first.
 *  Answered, it collapses to one line with the link to its channel. */
export default function TaskOfferCard({ messageId, block, conv }: { messageId: string; block: TaskOfferBlock; conv: ConversationWithMembers }) {
  const workspaces = useStore((s) => s.workspaces);
  const tipsSeen = useOnboarding((s) => s.tipsSeen);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<'start' | 'here' | null>(null);
  const [error, setError] = useState<{ what: 'start' | 'here'; text: string } | null>(null);
  const [whole, setWhole] = useState(false);
  // The Manager can't do the work itself, so only an agent's DM has Do it here.
  const canDoHere = conv.kind === 'direct' && !conv.members[0]?.admin;
  // In a work channel the suggestion is work that doesn't belong to it: a new task, or queued behind the work here.
  const inWork = conv.kind === 'group' && !isProjectPlanningChannel(conv);
  const startLabel = inWork ? 'Start as new task' : 'Start as task';
  const own = workspaces.find((w) => w.id === conv.workspaceId);
  // The only project there is needs no picking.
  const project = own ?? workspaces.find((w) => w.id === picked) ?? (workspaces.length === 1 ? workspaces[0] : undefined);

  const run = async (what: 'start' | 'here', work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(what); setError(null);
    try { await work(); } catch (e) { setError({ what, text: e instanceof Error ? e.message : String(e) }); } finally { setBusy(null); }
  };
  // The card turns into its one-line form on the server's message.updated event.
  const start = (ws: WorkspaceInfo) => run('start', async () => {
    if (!(await ensureProjectFolder(ws.id))) return;
    await api.startSuggestedTask(messageId, ws.id);
    useOnboarding.getState().tipUsed('start_task');
  });

  if (block.status !== 'open') return <Answered block={block} inWork={inWork} />;

  const long = isLong(block.brief);
  return (
    <div className="qc task-offer" role="group" aria-label="Suggested task">
      <div className="qc-kicker">Suggested task</div>
      <h3 className="qc-title wrap-any">{block.title}</h3>
      <Brief text={block.brief} clip={long && !whole} />
      {long && <Button appearance="link" className="quiet task-offer-more" aria-expanded={whole} onClick={() => setWhole((w) => !w)}>{whole ? 'Show less' : 'Show the whole brief'}</Button>}
      {own ? (
        <p className="qc-note">{inWork ? 'Recommended as a new task: it runs' : 'Runs'} in <b>{own.name}</b>, in its own channel{own.isGit ? ' and branch' : ''}{inWork ? ', apart from the work here' : ''}.</p>
      ) : (
        <div className="task-offer-project">
          <span>{workspaces.length ? 'Run it in' : 'It needs a project to run in.'}</span>
          {workspaces.length ? (
            <Select aria-label="Project for this task" placeholder="Pick a project" value={project?.id ?? ''}
              onChange={(v) => (v === ADD_PROJECT ? addProject(conv.id) : setPicked(v))}
              options={[...workspaces.map((w) => ({ value: w.id, label: w.name, media: <WorkspaceAvatar ws={w} size={16} /> })),
                { value: ADD_PROJECT, label: 'Add project…', media: <Icon name="plus" size={14} /> }]} />
          ) : <Button onClick={() => addProject(conv.id)}><Icon name="plus" size={13} />Add project…</Button>}
        </div>
      )}
      {canDoHere && tipsSeen !== null && !tipsSeen.includes('start_task') && (
        <div className="hint-box" role="note" aria-label="Tip">
          <span className="tip-badge">Tip</span><p className="min-w-0 flex-1">{TIP_TEXT.start_task}</p>
        </div>
      )}
      {error && <p className="task-offer-error" role="alert">{error.text}</p>}
      <div className="plan-actions">
        <Button appearance="primary" disabled={!!busy || !project || !!conv.archivedAt} data-tip={project ? undefined : 'Pick a project first'} onClick={() => project && void start(project)}>
          <Icon name="task" size={13} />{busy === 'start' ? 'Starting…' : error?.what === 'start' ? 'Try again' : startLabel}
        </Button>
        {inWork && <Button disabled={!!busy || !!conv.archivedAt} onClick={() => void run('here', () => api.doSuggestedTaskHere(messageId))}>Queue it here</Button>}
      </div>
      {canDoHere && <Button appearance="link" className="task-offer-here" disabled={!!busy} onClick={() => void run('here', () => api.doSuggestedTaskHere(messageId))}>Do it here</Button>}
    </div>
  );
}

/** Opens Create project, which then moves this chat into the new project: the card follows it. */
function addProject(dmId: string) {
  const { leaveEditor, openPanel } = useStore.getState();
  leaveEditor(() => openPanel({ kind: 'addWorkspace', moveDm: dmId }));
}

const STATE: Record<Exclude<TaskOfferBlock['status'], 'open'>, string> = { started: 'Started', here: 'In this chat', replaced: 'Replaced by a newer one' };

/** Whether the task's channel waits for the user. The chat doesn't hold that channel's messages, so the server says;
 *  asked again whenever something happens there, and after a reconnect. */
function useWaiting(channelId: string | undefined): boolean {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    setWaiting(false);
    if (!channelId) return;
    let latest = 0;
    const check = () => {
      const n = ++latest;
      api.taskWaiting(channelId).then((r) => { if (n === latest) setWaiting(r.waiting); }).catch(() => { /* the next event asks again */ });
    };
    const onEvent = (e: ServerEvent) => {
      const id = e.type === 'message.created' || e.type === 'message.updated' || e.type === 'turn.done' ? e.message.conversationId
        : e.type === 'approval.requested' || e.type === 'approval.resolved' ? e.approval.conversationId
        : e.type === 'conversation.cleared' ? e.conversationId : null;
      if (id === channelId || e.type === 'turn.snapshot') check();
    };
    check();
    serverEventListeners.add(onEvent);
    return () => { latest = -1; serverEventListeners.delete(onEvent); };
  }, [channelId]);
  return waiting;
}

function Answered({ block, inWork }: { block: TaskOfferBlock; inWork: boolean }) {
  const [shown, setShown] = useState(false);
  const channel = useStore((s) => s.conversations.find((c) => c.id === block.conversationId));
  const waiting = useWaiting(channel && !channel.archivedAt ? channel.id : undefined);
  const working = useStore((s) => !waiting && !!block.conversationId && isWorking(s, block.conversationId));
  const status = block.status as Exclude<TaskOfferBlock['status'], 'open'>;
  return (
    <div className="qc qc-compact done" role="group" aria-label="Suggested task">
      <div className="qc-meta">
        <Icon name="task" size={13} />
        <span className="min-w-0 flex-1 wrap-any">{block.title}</span>
        <Pill className={waiting ? 'accent' : working ? 'success' : undefined}>
          {status === 'started' && !working && !waiting && <Icon name="check" size={11} />}{waiting ? 'Waiting for you' : working ? 'Working' : inWork && status === 'here' ? 'In this channel' : STATE[status]}
        </Pill>
        {channel && <Button appearance="link" onClick={() => void useStore.getState().showInChat(channel.id, null)}>#{channel.title}</Button>}
        {status === 'started' && !channel && <span className="font-normal text-ink-muted">Its channel was deleted</span>}
        <Button appearance="link" className="quiet" aria-expanded={shown} onClick={() => setShown((s) => !s)}>{shown ? 'Hide brief' : 'Show brief'}</Button>
      </div>
      {shown && <Brief text={block.brief} />}
    </div>
  );
}

function Brief({ text, clip = false }: { text: string; clip?: boolean }) {
  return (
    <div className={`msg-body plan-body${clip ? ' clip' : ''}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>{text}</ReactMarkdown>
    </div>
  );
}
