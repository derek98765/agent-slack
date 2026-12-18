import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { isProjectPlanningChannel, type ConversationWithMembers, type ServerEvent, type TaskOfferBlock, type TipKind, type WorkspaceInfo } from 'shared';
import { api } from '../api.ts';
import { composer } from '../composer.ts';
import { ensureProjectFolder } from '../dmProject.ts';
import { openProjectBoard } from '../menus.ts';
import { TIP_TEXT, useOnboarding } from '../onboarding.ts';
import { isWorking, serverEventListeners, useStore } from '../store.ts';
import { type Choice, workChoices } from '../taskChoices.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import Select from './Select.tsx';
import { Button, Pill } from './ui/Controls.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

const ADD_PROJECT = 'add-project';
/** How the server ends the error when a chosen roster is gone: asking again can't work. */
const NO_OPTION = 'Ask the Manager for another option.';
type Answer = 'start' | 'todo' | 'here' | 'chat' | `option-${number}`;
/** A brief longer than this shows its first lines, with the rest behind "Show the whole brief". */
const isLong = (brief: string) => brief.length > 420 || brief.split('\n').length > 7;

/** A task an agent suggests instead of starting it (stage 52): the brief its channel would get, Start as task, Add to TODO
 *  (stage 53) and, in a work channel, Queue it here next to them. In a DM it asks how to work on it instead: the Manager's
 *  rosters, or an agent's channel or here, then Add to TODO and Keep chatting. With No project it asks for one first.
 *  Answered, it collapses to one line with the link to its channel or to the Tasks page. */
export default function TaskOfferCard({ messageId, block, conv }: { messageId: string; block: TaskOfferBlock; conv: ConversationWithMembers }) {
  const workspaces = useStore((s) => s.workspaces);
  const tipsSeen = useOnboarding((s) => s.tipsSeen);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<Answer | null>(null);
  const [error, setError] = useState<{ what: Answer; text: string } | null>(null);
  const [whole, setWhole] = useState(false);
  // Kept chatting isn't final: Show options opens the card again.
  const [reopened, setReopened] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => { if (reopened) card.current?.querySelector<HTMLElement>('.task-choice')?.focus(); }, [reopened]);
  const choices = workChoices(block, conv);
  // In an agent's DM, not the Manager's, which can't do the work itself.
  const agentDm = conv.kind === 'direct' && !conv.members[0]?.admin;
  // In a work channel the suggestion is work that doesn't belong to it: a new task, or queued behind the work here.
  const inWork = conv.kind === 'group' && !isProjectPlanningChannel(conv);
  const startLabel = inWork ? 'Start as new task' : 'Start as task';
  const own = workspaces.find((w) => w.id === conv.workspaceId);
  // The only project there is needs no picking.
  const project = own ?? workspaces.find((w) => w.id === picked) ?? (workspaces.length === 1 ? workspaces[0] : undefined);

  // One tip at a time: the one about starting a task first, where the card has it.
  const unseen = (tip: TipKind) => tipsSeen !== null && !tipsSeen.includes(tip);
  const tip = agentDm && unseen('start_task') ? 'start_task' : unseen('add_todo') ? 'add_todo' : null;

  const run = async (what: Answer, work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(what); setError(null);
    try { await work(); } catch (e) { setError({ what, text: e instanceof Error ? e.message : String(e) }); } finally { setBusy(null); }
  };
  // The card turns into its one-line form on the server's message.updated event.
  const start = (ws: WorkspaceInfo, option?: number) => run(option === undefined ? 'start' : `option-${option}`, async () => {
    if (!(await ensureProjectFolder(ws.id))) return;
    await api.startSuggestedTask(messageId, ws.id, option);
    useOnboarding.getState().tipUsed('start_task');
  });
  const addToTodo = (ws: WorkspaceInfo) => run('todo', async () => {
    await api.addSuggestedTaskToTodo(messageId, ws.id);
    useOnboarding.getState().tipUsed('add_todo');
  });

  const doHere = () => run('here', () => api.doSuggestedTaskHere(messageId));
  const keepChatting = () => run('chat', async () => {
    if (block.status === 'open') await api.keepChattingAboutTask(messageId);
    setReopened(false);
    if (useStore.getState().activeId === conv.id) composer.focus?.();
  });

  if (block.status !== 'open' && !(block.status === 'chatting' && reopened)) return <Answered block={block} inWork={inWork} onShowOptions={() => setReopened(true)} />;

  const long = isLong(block.brief);
  const choose = (c: Choice) => (c.kind === 'here' ? void doHere() : project && void start(project, c.kind === 'option' ? c.index : undefined));
  return (
    <div ref={card} className="qc task-offer" role="group" aria-label="Suggested task">
      <div className="qc-kicker">{choices ? 'How should we work on this?' : 'Suggested task'}</div>
      <h3 className="qc-title wrap-any">{block.title}</h3>
      <Brief text={block.brief} clip={long && !whole} />
      {long && <Button appearance="link" className="quiet task-offer-more" aria-expanded={whole} onClick={() => setWhole((w) => !w)}>{whole ? 'Show less' : 'Show the whole brief'}</Button>}
      {own ? (
        <p className="qc-note">{choices ? <>In <b>{own.name}</b>.</> : <>{inWork ? 'Recommended as a new task: it runs' : 'Runs'} in <b>{own.name}</b>, in its own channel{own.isGit ? ' and branch' : ''}{inWork ? ', apart from the work here' : ''}.</>}</p>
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
      {tip && (
        <div className="hint-box" role="note" aria-label="Tip">
          <span className="tip-badge">Tip</span><p className="min-w-0 flex-1">{TIP_TEXT[tip]}</p>
        </div>
      )}
      {error && <p className="task-offer-error" role="alert">{error.text}</p>}
      {choices ? (<>
        <div className="task-choices">
          {choices.map((c) => {
            const key: Answer = c.kind === 'option' ? `option-${c.index}` : c.kind === 'here' ? 'here' : 'start';
            const needsProject = c.kind !== 'here';
            return (
              <ChoiceButton key={key} choice={c} only={choices.length === 1} disabled={!!busy || (needsProject && (!project || !!conv.archivedAt))}
                tip={needsProject && !project ? 'Pick a project first' : undefined}
                label={key === 'here' ? c.label : busy === key ? 'Starting…' : error?.what === key && !error.text.endsWith(NO_OPTION) ? 'Try again' : c.label}
                onClick={() => choose(c)} />
            );
          })}
        </div>
        <div className="task-offer-links">
          <Button appearance="link" disabled={!!busy || !project || !!conv.archivedAt} data-tip={project ? undefined : 'Pick a project first'} onClick={() => project && void addToTodo(project)}>
            {busy === 'todo' ? 'Adding…' : 'Add to TODO'}
          </Button>
          <Button appearance="link" disabled={!!busy} onClick={() => void keepChatting()}>Keep chatting</Button>
        </div>
      </>) : (<>
      <div className="plan-actions">
        <Button appearance="primary" disabled={!!busy || !project || !!conv.archivedAt} data-tip={project ? undefined : 'Pick a project first'} onClick={() => project && void start(project)}>
          <Icon name="task" size={13} />{busy === 'start' ? 'Starting…' : error?.what === 'start' ? 'Try again' : startLabel}
        </Button>
        <Button disabled={!!busy || !project || !!conv.archivedAt} data-tip={project ? undefined : 'Pick a project first'} onClick={() => project && void addToTodo(project)}>
          <Icon name="list-ul" size={13} />{busy === 'todo' ? 'Adding…' : 'Add to TODO'}
        </Button>
        {inWork && <Button disabled={!!busy || !!conv.archivedAt} onClick={() => void doHere()}>Queue it here</Button>}
      </div>
      </>)}
    </div>
  );
}

/** One way to work on the task, full width: its label, a Recommended pill on the first, a roster's avatars and names,
 *  and a muted line saying why or what it means. */
function ChoiceButton({ choice, only, label, disabled, tip, onClick }: { choice: Choice; only: boolean; label: string; disabled: boolean; tip?: string; onClick: () => void }) {
  const agents = useStore((s) => s.agents);
  const team = choice.kind === 'option' ? choice.agentIds.flatMap((id) => agents.find((a) => a.id === id) ?? []) : [];
  const note = choice.kind === 'option' ? choice.reason : choice.note;
  return (
    <Button appearance={choice.recommended ? 'primary' : 'neutral'} className="task-choice" disabled={disabled} data-tip={tip} onClick={onClick}>
      <span className="task-choice-head">
        {label}
        {choice.recommended && !only && <Pill className="success">Recommended</Pill>}
      </span>
      {team.length > 0 && (
        <span className="task-choice-team">
          <span className="avatar-stack" aria-hidden>
            {team.map((a, i) => <span key={a.id} style={{ zIndex: team.length - i }}><AgentAvatar agent={a} size={20} badge={false} /></span>)}
          </span>
          <span className="min-w-0 wrap-any">{team.map((a) => a.name).join(', ')}</span>
        </span>
      )}
      {note && <span className="task-choice-note">{note}</span>}
    </Button>
  );
}

/** Opens Create project, which then moves this chat into the new project: the card follows it. */
function addProject(dmId: string) {
  const { leaveEditor, openPanel } = useStore.getState();
  leaveEditor(() => openPanel({ kind: 'addWorkspace', moveDm: dmId }));
}

const STATE: Record<Exclude<TaskOfferBlock['status'], 'open'>, string> = { started: 'Started', here: 'In this chat', todo: 'Added to TODO', replaced: 'Replaced by a newer one', chatting: 'Kept chatting' };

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

function Answered({ block, inWork, onShowOptions }: { block: TaskOfferBlock; inWork: boolean; onShowOptions: () => void }) {
  const [shown, setShown] = useState(false);
  const channel = useStore((s) => s.conversations.find((c) => c.id === block.conversationId));
  const todoProject = useStore((s) => (block.status === 'todo' ? s.workspaces.find((w) => w.id === block.workspaceId) : undefined));
  const waiting = useWaiting(channel && !channel.archivedAt ? channel.id : undefined);
  const working = useStore((s) => !waiting && !!block.conversationId && isWorking(s, block.conversationId));
  const status = block.status as Exclude<TaskOfferBlock['status'], 'open'>;
  return (
    <div className="qc qc-compact done" role="group" aria-label="Suggested task">
      <div className="qc-meta">
        <Icon name="task" size={13} />
        <span className="min-w-0 flex-1 wrap-any">{block.title}</span>
        <Pill className={waiting ? 'accent' : working ? 'success' : undefined}>
          {(status === 'todo' || (status === 'started' && !working && !waiting)) && <Icon name="check" size={11} />}{waiting ? 'Waiting for you' : working ? 'Working' : inWork && status === 'here' ? 'In this channel' : STATE[status]}
        </Pill>
        {channel && <Button appearance="link" onClick={() => void useStore.getState().showInChat(channel.id, null)}>#{channel.title}</Button>}
        {todoProject && <Button appearance="link" onClick={() => useStore.getState().leaveEditor(() => openProjectBoard(todoProject.id))}>Open Tasks</Button>}
        {status === 'started' && !channel && <span className="font-normal text-ink-muted">Its channel was deleted</span>}
        {status === 'chatting' && <Button appearance="link" onClick={onShowOptions}>Show options</Button>}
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
