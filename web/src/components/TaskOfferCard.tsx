import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { isProjectPlanningChannel, type ConversationWithMembers, type ServerEvent, type TaskOfferBlock, type WorkspaceInfo } from 'shared';
import { api } from '../api.ts';
import { composer } from '../composer.ts';
import { ensureProjectFolder } from '../dmProject.ts';
import { openProjectBoard } from '../menus.ts';
import { useOnboarding } from '../onboarding.ts';
import { isWorking, serverEventListeners, useStore } from '../store.ts';
import { additionMark, type Choice, newAgentFace, workChoices } from '../taskChoices.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import Select from './Select.tsx';
import { Button, Pill } from './ui/Controls.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

const ADD_PROJECT = 'add-project';
/** How the server ends the error when a chosen roster is gone: asking again can't work. */
const NO_OPTION = 'Ask the Manager for another option.';
/** A plan longer than this shows its first lines, with the rest behind "Show more". */
const isLong = (brief: string) => brief.length > 600 || brief.split('\n').length > 10;
type Answer = 'start' | 'todo' | 'here' | 'chat' | `option-${number}`;
/** The last way in a DM's card: not yet, talk it over first. */
type Row = Choice | { kind: 'chat'; label: string; note: string; recommended: false };
const KEEP_CHATTING: Row = { kind: 'chat', label: "Let's keep chatting", note: 'Not ready yet. We keep talking it over here first.', recommended: false };

/** A task an agent suggests instead of starting it (stage 52): the brief its channel would get, Start as task, Add to TODO
 *  (stage 53) and, in a work channel, Queue it here next to them. In a DM it asks how to work on it instead: the Manager's
 *  rosters, or an agent's channel or here, then Add to TODO and Keep chatting. With No project it asks for one first.
 *  Answered, it collapses to one line with the link to its channel or to the Tasks page. */
export default function TaskOfferCard({ messageId, block, conv }: { messageId: string; block: TaskOfferBlock; conv: ConversationWithMembers }) {
  const workspaces = useStore((s) => s.workspaces);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<Answer | null>(null);
  const [error, setError] = useState<{ what: Answer; text: string } | null>(null);
  const [whole, setWhole] = useState(false);
  const [choice, setChoice] = useState(0);
  // Kept chatting isn't final: Show options opens the card again.
  const [reopened, setReopened] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => { if (reopened) card.current?.querySelector<HTMLElement>('.task-choice[aria-checked="true"], .task-offer-start')?.focus(); }, [reopened]);
  const choices = workChoices(block, conv);
  // In a work channel the suggestion is work that doesn't belong to it: a new task, or queued behind the work here.
  const inWork = conv.kind === 'group' && !isProjectPlanningChannel(conv);
  const startLabel = inWork ? 'Start as new task' : 'Start as task';
  const own = workspaces.find((w) => w.id === conv.workspaceId);
  // The only project there is needs no picking.
  const project = own ?? workspaces.find((w) => w.id === picked) ?? (workspaces.length === 1 ? workspaces[0] : undefined);

  const run = async (what: Answer, work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(what); setError(null);
    try { await work(); } catch (e) { setError({ what, text: e instanceof Error ? e.message : String(e) }); } finally { setBusy(null); }
  };
  // The card turns into its one-line form on the server's message.updated event.
  const start = (ws: WorkspaceInfo, option?: number) => run(option === undefined ? 'start' : `option-${option}`, async () => {
    if (!(await ensureProjectFolder(ws.id))) return;
    const { conversation } = await api.startSuggestedTask(messageId, ws.id, option);
    useOnboarding.getState().tipUsed('start_task');
    const store = useStore.getState();
    if (!store.conversations.some((c) => c.id === conversation.id)) {
      store.handle({ type: 'conversation.created', conversation });
    }
    await store.showInChat(conversation.id, null);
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

  const long = isLong(block.brief);
  // The plan is part of the message: it stays after the card is answered (a replaced one gives way to the newer card).
  const plan = (
    <div className="task-offer-plan">
      <h3 className="task-offer-plan-title wrap-any">{block.title}</h3>
      <Brief text={block.brief} clip={long && !whole} />
      {long && <Button appearance="link" className="quiet task-offer-more" aria-expanded={whole} onClick={() => setWhole((w) => !w)}>{whole ? 'Show less' : 'Show more'}</Button>}
    </div>
  );
  if (block.status !== 'open' && !(block.status === 'chatting' && reopened)) {
    // The way the user started it, by the name its row had: a roster, Work in a channel, or Start as task.
    const startedAs = choices?.find((c) => c.kind === 'channel' || (c.kind === 'option' && c.index === block.chosen))?.label ?? startLabel;
    return <>{block.status !== 'replaced' && plan}<Answered block={block} inWork={inWork} startedAs={startedAs} onShowOptions={() => setReopened(true)} /></>;
  }

  const rows: Row[] | null = choices && [...choices, KEEP_CHATTING];
  const choose = (c: Row) => (c.kind === 'chat' ? void keepChatting() : c.kind === 'here' ? void doHere() : project && void start(project, c.kind === 'option' ? c.index : undefined));
  const way = rows?.[Math.min(choice, rows.length - 1)];
  const pickedKey: Answer | null = !way ? null : way.kind === 'option' ? `option-${way.index}` : way.kind === 'here' || way.kind === 'chat' ? way.kind : 'start';
  const needsProject = way ? way.kind !== 'here' && way.kind !== 'chat' : true;
  const noProject = needsProject && !project;
  return (<>
    {plan}
    <div ref={card} className="qc task-offer" role="group" aria-label="Suggested task">
      <h3 className="qc-title">{choices ? 'How should we work on this?' : inWork ? 'Start this as a new task?' : 'Start this as a task?'}</h3>
      {own && (
        <p className="qc-note">{choices ? <>In <b>{own.name}</b></> : <>{inWork ? 'It runs' : 'Runs'} in <b>{own.name}</b>, in its own channel{own.isGit ? ' and branch' : ''}{inWork ? ', apart from the work here' : ''}.</>}</p>
      )}
      {!own && (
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
      {error && <p className="task-offer-error" role="alert">{error.text}</p>}
      {rows && way && pickedKey ? (<>
        <div className="task-choices" role="radiogroup" aria-label="How to work on it">
          {rows.map((c, i) => <ChoiceRow key={i} choice={c} on={c === way} disabled={!!busy} onPick={() => setChoice(i)} />)}
        </div>
        <div className="task-offer-actions">
          <Button disabled={!!busy || !project || !!conv.archivedAt} data-tip={project ? undefined : 'Pick a project first'} onClick={() => project && void addToTodo(project)}>
            {busy === 'todo' ? 'Adding…' : 'Add to TODO'}
          </Button>
          <Button appearance="primary" className="task-offer-start" disabled={!!busy || (needsProject && (noProject || !!conv.archivedAt))}
            data-tip={noProject ? 'Pick a project first' : undefined} onClick={() => choose(way)}>
            {way.kind === 'chat' ? way.label : busy === pickedKey && pickedKey !== 'here' ? 'Starting…' : error?.what === pickedKey && pickedKey !== 'here' && !error.text.endsWith(NO_OPTION) ? 'Try again' : way.kind === 'here' ? 'Do it here' : way.kind === 'option' && way.adds ? 'Add and start' : 'Start'}
          </Button>
        </div>
      </>) : (
        <div className="task-offer-actions">
          {inWork && <Button appearance="link" className="quiet" disabled={!!busy || !!conv.archivedAt} onClick={() => void doHere()}>Queue it here</Button>}
          <Button disabled={!!busy || !project || !!conv.archivedAt} data-tip={project ? undefined : 'Pick a project first'} onClick={() => project && void addToTodo(project)}>
            {busy === 'todo' ? 'Adding…' : 'Add to TODO'}
          </Button>
          <Button appearance="primary" disabled={!!busy || !project || !!conv.archivedAt} data-tip={project ? undefined : 'Pick a project first'} onClick={() => project && void start(project)}>
            {busy === 'start' ? 'Starting…' : error?.what === 'start' ? 'Try again' : startLabel}
          </Button>
        </div>
      )}
    </div>
  </>);
}

/** One way to work on the task (or Keep chatting): a radio row with its label, "Recommended" on the first, the roster's avatars at the
 *  right (names in their tip), and the reason under it. */
function ChoiceRow({ choice, on, disabled, onPick }: { choice: Row; on: boolean; disabled: boolean; onPick: () => void }) {
  const agents = useStore((s) => s.agents);
  const adds = (choice.kind === 'option' && choice.adds) || [];
  const team = choice.kind === 'option'
    ? [...choice.agentIds.flatMap((id) => agents.find((a) => a.id === id) ?? []), ...adds.filter((a) => !a.agentId).map(newAgentFace)] : [];
  const note = choice.kind === 'option' ? choice.reason : choice.note;
  return (
    <Button appearance="plain" type="button" role="radio" aria-checked={on} className="qc-row task-choice" disabled={disabled} onClick={onPick}>
      <span className="engine-radio" aria-hidden />
      <span className="qc-text">
        <span className="task-choice-head">
          <span className="task-choice-label">{choice.label}</span>
          {choice.recommended && <Pill className="success">Recommended</Pill>}
        </span>
        {note && <span className="task-choice-note">{note}</span>}
        {adds.map((a) => (
          <span key={a.templateId} className="task-choice-add"><b>{a.name}</b><Pill className="accent framed">{additionMark(a)}</Pill></span>
        ))}
      </span>
      {team.length > 0 && (
        <span className="avatar-stack task-choice-team" data-tip={team.map((a) => a.name).join(', ')} aria-label={team.map((a) => a.name).join(', ')}>
          {team.map((a, i) => <span key={a.id} style={{ zIndex: team.length - i }}><AgentAvatar agent={a} size={36} badge={false} /></span>)}
        </span>
      )}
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

function Answered({ block, inWork, startedAs, onShowOptions }: { block: TaskOfferBlock; inWork: boolean; startedAs: string; onShowOptions: () => void }) {
  const [shown, setShown] = useState(false);
  const channel = useStore((s) => s.conversations.find((c) => c.id === block.conversationId));
  const todoProject = useStore((s) => (block.status === 'todo' ? s.workspaces.find((w) => w.id === block.workspaceId) : undefined));
  const waiting = useWaiting(channel && !channel.archivedAt ? channel.id : undefined);
  const working = useStore((s) => !waiting && !!block.conversationId && isWorking(s, block.conversationId));
  const status = block.status as Exclude<TaskOfferBlock['status'], 'open'>;
  const openChannel = () => channel && void useStore.getState().showInChat(channel.id, null);

  if (status === 'replaced') {
    return (
      <div className="qc qc-compact done" role="group" aria-label="Suggested task">
        <div className="qc-meta">
          <Icon name="task" size={13} />
          <span className="min-w-0 flex-1 wrap-any">{block.title}</span>
          <Pill>{STATE.replaced}</Pill>
          <Button appearance="link" className="quiet" aria-expanded={shown} onClick={() => setShown((s) => !s)}>{shown ? 'Hide brief' : 'Show brief'}</Button>
        </div>
        {shown && <Brief text={block.brief} boxed />}
      </div>
    );
  }

  // "You chose X", a line saying what that means now, and the next step at the right.
  const chose = status === 'chatting' ? 'Keep chatting' : status === 'todo' ? 'Add to TODO' : status === 'here' ? (inWork ? 'Queue it here' : 'Do it here') : startedAs;
  const sub = status === 'chatting' ? 'We keep talking it over here first.'
    : status === 'todo' ? <>Added to {todoProject ? <b>{todoProject.name}</b> : 'the project'}'s TODO. Nothing has started.</>
    : status === 'here' ? (inWork ? 'Done in this channel, after the current work.' : 'Being done in this chat.')
    : channel ? <>Runs in <Button appearance="link" onClick={openChannel}>#{channel.title}</Button></> : 'Its channel was deleted.';
  const pill = status === 'started' && channel ? (waiting ? <Pill className="accent">Waiting for you</Pill> : working ? <Pill className="success">Working</Pill> : <Pill>Started</Pill>) : null;
  return (
    <div className="qc task-offer-answered" role="group" aria-label="Suggested task">
      <span className="task-offer-answered-icon"><Icon name={status === 'chatting' ? 'chat' : status === 'todo' ? 'list-ul' : 'code'} size={14} /></span>
      <div className="min-w-0 flex-1">
        <p className="task-offer-answered-title">You chose <b>{chose}</b></p>
        <p className="task-offer-answered-sub">{sub}</p>
      </div>
      {pill}
      {status === 'chatting' && <Button compact onClick={onShowOptions}>Show options</Button>}
      {status === 'todo' && todoProject && <Button compact onClick={() => useStore.getState().leaveEditor(() => openProjectBoard(todoProject.id))}>Open Tasks</Button>}
      {status === 'started' && channel && <Button compact onClick={openChannel}>Open channel</Button>}
    </div>
  );
}

function Brief({ text, clip = false, boxed = false }: { text: string; clip?: boolean; boxed?: boolean }) {
  return (
    <div className={`msg-body${boxed ? ' plan-body' : ''}${clip ? ' task-offer-clip' : ''}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>{text}</ReactMarkdown>
    </div>
  );
}
