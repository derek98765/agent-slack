import { api } from '../api.ts';
import GuidedSetup, { WorkCard } from './GuidedSetup.tsx';
import { useSetup } from '../setup.ts';
import { Button, Card, Pill } from './ui/Controls.tsx';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AnimatePresence, motion } from 'motion/react';
import { fade, slideUp, variants } from '../motion.ts';
import { Skeleton, SkelMessages } from './Skeleton.tsx';
import { costLevel, groupMessages, livePhase, messageParts, shortenPath as shorten, waitingAskIds } from '../format.ts';
import { liveTurnsFor, serverEventListeners, useStore } from '../store.ts';
import { hasWorkTrace, liveAgentStatus, traceForReply, traceForTeamJob, updateActivityTrace, type ActivityTrace } from '../agentActivity.ts';
import { useTasks } from '../tasks.ts';
import ApprovalCard from './ApprovalCard.tsx';
import { PinnedQuestions } from './QuestionCard.tsx';
import { pinnedQuestionIds } from '../questions.ts';
import { adminOf, currentTeamProposal, effectiveMode, ENGINES, firstChatRoster, isDiscussionChannel, isFirstChatWorkPrompt, isProjectPlanningChannel, planOf, projectOfferOf, questionOf, taskReportOf, type Approval, type ConversationWithMembers, type Message, type MessageBlock, type TeamRoundJob } from 'shared';
import Composer from './Composer.tsx';
import { AgentActivityPanel, AgentStatusBar, DirectTyping } from './AgentActivity.tsx';
import MessageRow from './MessageRow.tsx';
import TeamMap from './TeamMap.tsx';
import { SidePane } from './SidePane.tsx';
import SwitchNotice from './SwitchNotice.tsx';
import { composer } from '../composer.ts';
import { AgentAvatar } from './Avatar.tsx';
import { learnFromSession } from '../sessionReview.ts';
import Icon from './Icon.tsx';
import { openMenuUnder } from '../menu.tsx';
import TipCard, { ContextTip } from './TipCard.tsx';
import ProjectChip from './ProjectChip.tsx';
import TodoBars from './TodoBar.tsx';
import { replyProjects } from '../dmProject.ts';
import { agentIntro } from '../agentsPage.ts';
import { editedByAgent } from '../agentChanges.ts';
import { useStatusPanel } from '../statusPanel.ts';
import { archiveItem } from '../menus.ts';
import ProjectOfferCard from './ProjectOfferCard.tsx';
import TaskReportCard from './TaskReportCard.tsx';

/** Chat opens the last conversation, so this is only for when there is none at all. */
function NothingOpen() {
  return (
    <main className="grid place-items-center p-8">
      <div className="empty col"><p className="empty-title">Nothing to open yet</p><p className="empty-text">Create a channel or an agent in the sidebar to start chatting.</p></div>
    </main>
  );
}


const NO_MESSAGES: Message[] = [];
const NO_APPROVALS: Approval[] = [];

export default function MessagePane() {
  // Only what this chat shows: text streaming in another conversation must not render it again.
  const activeId = useStore((s) => s.activeId);
  const conversations = useStore((s) => s.conversations);
  const { openDetails, openAgent, stopAll, updateLimits, openMembers } = useStore(useShallow((s) => ({
    openDetails: s.openDetails, openAgent: s.openAgent, stopAll: s.stopAll, updateLimits: s.updateLimits, openMembers: s.openMembers,
  })));
  const history = useStore((s) => (s.activeId ? s.messages[s.activeId] : undefined)) ?? NO_MESSAGES;
  const lives = useStore(useShallow((s) => (s.activeId ? liveTurnsFor(s.liveTurns, s.activeId) : [])));
  const pending = useStore((s) => (s.activeId ? s.approvals[s.activeId] : undefined)) ?? NO_APPROVALS;
  const highlightId = useStore((s) => s.highlightId);
  const target = useStore((s) => (activeId ? s.targets[activeId] : undefined));
  const workspaces = useStore((s) => s.workspaces);
  const openTask = useStore((s) => s.openTask);
  const task = useTasks((s) => s.tasks.find((t) => t.conversationId === activeId));
  const conv = conversations.find((c) => c.id === activeId);
  const typingReplyId = useStore((s) => activeId ? s.typingReplies[activeId] : undefined);
  const list = typingReplyId ? history.filter((message) => message.id !== typingReplyId) : history;
  const loaded = useStore((s) => s.loaded);
  const msgsLoaded = useStore((s) => (activeId ? !!s.loadedMsgs[activeId] : false));
  const guidedStep = useSetup((s) => s.state?.page === 'app' && s.state.conversationId === activeId ? s.state.guidedStep : null);
  const starterWorkspaceId = useSetup((s) => s.state?.page === 'app' && s.state.conversationId === activeId ? s.state.starterWorkspaceId : undefined);
  // Messages already there when the conversation opened show at once; ones that arrive while it's open slide in.
  // `skeleton`: its messages were still loading when it opened, so they only fade in over the skeleton; a conversation
  // that was ready fades and lifts 6px instead.
  const initial = useRef<{ id: string | null; ids: Set<string> | null; skeleton: boolean }>({ id: null, ids: null, skeleton: false });
  if (initial.current.id !== activeId || (!initial.current.ids && msgsLoaded)) {
    const skeleton = initial.current.id !== activeId ? !msgsLoaded : initial.current.skeleton;
    initial.current = { id: activeId, ids: msgsLoaded ? new Set(list.map((m) => m.id)) : null, skeleton };
  }
  const fresh = (id: string) => !!initial.current.ids && !initial.current.ids.has(id);
  const live = lives.length > 0;
  // Changes only when something visible changes: a bubble finished, a tool started or ended, or the state flipped.
  const liveKey = lives.map((t) => { const p = livePhase(t); return `${t.turnId}:${t.blocks.length}:${messageParts(t.blocks, t.liveText).length}:${p.phase}:${p.tool}`; }).join('|');
  const waves = useStore((s) => activeId ? s.queues[activeId] : undefined) ?? [];
  const teamRound = useStore((s) => activeId ? s.teamRounds[activeId] : undefined);
  const profile = useStore((s) => s.profile);
  const [teamOpenFor, setTeamOpenFor] = useState<string | null>(null);
  const [teamJobId, setTeamJobId] = useState<string | null>(null);
  const [returnTo, setReturnTo] = useState<string>();
  const teamInvoker = useRef<HTMLElement>(null);
  const [selection, setSelection] = useState<ActivityTrace | null>(null);
  const trace = selection?.conversationId === activeId ? selection : null;
  const trigger = useRef<HTMLElement>(null);
  const openActivity = (next: ActivityTrace, source: HTMLElement) => {
    trigger.current = source;
    setTeamOpenFor(null);
    setTeamJobId(null);
    setSelection(next);
  };
  const openTeam = (source?: HTMLElement, focusAgent?: string) => {
    if (source) teamInvoker.current = source;
    setReturnTo(focusAgent);
    setSelection(null);
    setTeamJobId(null);
    setTeamOpenFor(activeId);
  };
  const closeActivity = () => {
    setTeamOpenFor(null);
    setTeamJobId(null);
    setSelection(null);
    if (trigger.current?.isConnected) trigger.current.focus();
    else if (teamInvoker.current?.isConnected) teamInvoker.current.focus();
    else composer.focus?.();
    trigger.current = null;
  };
  useEffect(() => {
    const update = (event: Parameters<typeof updateActivityTrace>[1]) => {
      const { liveTurns: current, messages, teamRounds } = useStore.getState();
      const at = new Date().toISOString();
      setSelection((previous) => {
        if (!previous) return previous;
        if ((event.type === 'team.round' || event.type === 'turn.snapshot') && teamJobId) {
          const job = teamRounds[previous.conversationId]?.jobs.find((item) => item.id === teamJobId);
          if (job) return traceForTeamJob(job, previous.conversationId, job.turnId ? current[job.turnId] : undefined,
            messages[previous.conversationId]?.find((item) => item.id === job.messageId), previous);
        }
        return updateActivityTrace(previous, event, current, at);
      });
    };
    serverEventListeners.add(update);
    return () => { serverEventListeners.delete(update); };
  }, [teamJobId]);
  useEffect(() => {
    setSelection(null);
    setTeamOpenFor(null);
    setTeamJobId(null);
    trigger.current = null;
    teamInvoker.current = null;
  }, [activeId]);
  // Waiting engine switches take room above the message box: the list follows, so the last reply stays in view.
  const switching = conv?.members.filter((m) => m.switching).length ?? 0;
  // Keyed by conversation so switching conversations closes the modal.
  const bottom = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // Jumping to a search hit centers it; the highlight fading out later must NOT trigger the bottom scroll below.
  useEffect(() => {
    if (highlightId) document.getElementById(`msg-${highlightId}`)?.scrollIntoView({ block: 'center' });
  }, [highlightId]);
  // The list follows what comes in only while it shows its end: someone reading further up stays where they are. Opening
  // a conversation, its messages loading, or the user's own message still takes it to the end.
  const atEnd = useRef(true);
  const followed = useRef<{ opened: string; userMessage: string | undefined }>({ opened: '', userMessage: undefined });
  const lastUserMessage = [...list].reverse().find((message) => message.sender === 'user')?.id;
  const onScroll = () => {
    const el = scroller.current;
    if (el) atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  useEffect(() => {
    // Scroll the list only: scrollIntoView would also scroll the app's own boxes and shift the page up.
    const el = scroller.current;
    if (!el || useStore.getState().highlightId) return;
    const opened = `${activeId}:${msgsLoaded}`;
    const fresh = followed.current.opened !== opened;
    const sent = !fresh && lastUserMessage !== followed.current.userMessage;
    followed.current = { opened, userMessage: lastUserMessage };
    if (fresh || sent || atEnd.current) {
      el.scrollTop = el.scrollHeight;
      atEnd.current = true;
    }
  }, [list.length, typingReplyId, liveKey, pending.length, activeId, switching, msgsLoaded, guidedStep, lastUserMessage]);

  // The top bar's Status button opens and closes this chat's panel.
  const statusToggle = useRef<((source: HTMLElement) => void) | null>(null);
  const hasConv = !!conv;
  // Each reply's Activity button keeps one handler across renders, so a row whose message did not change is not rendered again.
  const openReplyActivity = useRef<(id: string, button: HTMLElement) => void>(() => {});
  const activityHandlers = useRef(new Map<string, (button: HTMLButtonElement) => void>());
  const activityFor = (id: string) => {
    let handler = activityHandlers.current.get(id);
    if (!handler) {
      handler = (button) => openReplyActivity.current(id, button);
      activityHandlers.current.set(id, handler);
    }
    return handler;
  };
  useEffect(() => {
    if (!hasConv) return;
    useStatusPanel.setState({ toggle: (source) => statusToggle.current?.(source) });
    return () => useStatusPanel.setState({ toggle: null, open: false });
  }, [hasConv]);
  // Open while Status or an agent's Activity shows: the button then closes the pane.
  const paneOpen = useRef(false);
  useEffect(() => { if (useStatusPanel.getState().open !== paneOpen.current) useStatusPanel.setState({ open: paneOpen.current }); });
  if (!conv) return loaded ? <NothingOpen /> : <ChatSkeleton />;
  // A former member (an old admin, say) keeps its name and face on what it wrote here.
  const agentById = new Map([...conversations.flatMap((c) => c.members), ...conv.members].map((a) => [a.id, a]));
  const archived = !!conv.archivedAt;
  const planning = isProjectPlanningChannel(conv);
  const projectTeam = planning ? currentTeamProposal(list) : null;
  const starterMain = !archived && starterWorkspaceId
    ? conversations.find((conversation) => conversation.isMain && conversation.workspaceId === starterWorkspaceId)
    : undefined;
  const teamOfferId = !archived && (guidedStep === 'team' || starterMain)
    ? list.find((message) => message.sender === 'agent' && firstChatRoster(message.text)?.suggested)?.id
    : undefined;
  // The work card sits under the Manager's work question while it waits (one card, however often the list renders).
  const workPromptId = !archived && guidedStep === 'work'
    ? list.find((message) => message.sender === 'agent' && isFirstChatWorkPrompt(message.text))?.id
    : undefined;
  const talk = isDiscussionChannel(conv);
  const primary = conv.kind === 'direct' ? conv.members[0] : undefined;
  const subtitle = primary ? agentIntro(primary) : `Members: ${conv.members.map((m) => m.name).join(', ')}`;
  const wsName = target?.workspaceId ? workspaces.find((w) => w.id === target.workspaceId)?.name : undefined;
  // A Mind runs on HelloMinds: no folder or branch here.
  const onMinds = primary?.engine === 'minds';
  const branch = !onMinds && !planning && (!target || target.mode === 'worktree' || target.needsPath)
    ? conv.branch ?? target?.branch
    : null;
  const worktreePath = branch && target?.mode === 'worktree' && target.branch === branch ? target.cwd : null;
  const where = !target || onMinds ? null
    : target.mode === 'scratch' ? 'No project'
    : target.mode === 'worktree' ? wsName
    : target.mode === 'dir' ? (wsName ?? shorten(target.cwd))
    : shorten(target.cwd);
  const whereIcon = target?.warning ? 'warning' : 'folder';
  const memberNames = conv.members.map((m) => m.name);
  const groups = groupMessages(list, lives);
  // In a DM each reply says which project it ran in, after the chat first moved (stage 47).
  const projectOf = conv.kind === 'direct' ? replyProjects(list) : null;
  const previewed = new Set(list.flatMap((m) => m.blocks.flatMap((b) => (b.type === 'preview' && b.conversationId === conv.id ? b.pages.map((p) => p.path) : []))));
  const scopeMessages = projectTeam ? list.filter((message) => !message.blocks.some((block) => block.type === 'team_decision')) : list;
  const waitingAsks = waitingAskIds(scopeMessages);
  // Open questions stay in the list and are also pinned above the message box until answered.
  const pinnedIds = new Set(pinnedQuestionIds(scopeMessages));
  const pinnedMessages = list.filter((m) => pinnedIds.has(m.id));
  const pinned = pinnedMessages.map((m) => ({ id: m.id, block: (questionOf(m) ?? planOf(m))!, agent: m.agentId ? agentById.get(m.agentId) : undefined }));
  const waitingFor = new Map<string, 'question' | 'plan'>();
  for (const m of pinnedMessages) {
    const block = questionOf(m) ?? planOf(m);
    if (m.agentId && block?.status === 'waiting') waitingFor.set(m.agentId, block.type);
  }
  const tracedMessages = new Map(list.filter((m) => m.sender === 'agent' && m.agentId && hasWorkTrace(m.blocks)).map((m) => [m.id, m]));
  openReplyActivity.current = (id, button) => {
    const reply = tracedMessages.get(id);
    if (reply) openActivity(traceForReply(reply, undefined), button);
  };
  const savedTrace = trace?.phase === 'unavailable' ? list.find((m) => m.agentId === trace.agentId && m.createdAt === trace.startedAt && m.sender === 'agent') : undefined;
  const shownTrace = savedTrace && trace ? traceForReply(savedTrace, undefined, trace) : trace;
  // A DM has no rounds: its Status is you and the agent, working while a turn of its runs.
  const dmTurn = conv.kind === 'direct' && primary ? lives.find((turn) => turn.agentId === primary.id) : undefined;
  const dmLast = conv.kind === 'direct' ? [...list].reverse().find((message) => message.sender === 'agent') : undefined;
  const mapRound = conv.kind === 'group'
    ? teamRound?.jobs.length ? teamRound : undefined
    : primary && dmTurn ? { id: -2, conversationId: conv.id, coordinatorId: null, jobs: [{
      id: `dm:${dmTurn.turnId}`, agentId: primary.id, fromAgentId: null, waitingFor: [], phase: 'working' as const, turnId: dmTurn.turnId, messageId: dmLast?.id,
    }] } : undefined;
  // Status opens in any channel or DM, even before any work.
  const teamOpen = teamOpenFor === conv.id;

  const replyBlocks = list.filter((m) => m.sender === 'agent').reverse().flatMap((m) => m.blocks);
  const liveStatuses = new Map(lives.map((turn) => [turn.turnId, liveAgentStatus(turn, pending, waitingFor.get(turn.agentId), conv.kind === 'group' && conv.orchestratorId === turn.agentId)]));
  paneOpen.current = teamOpen || !!shownTrace;
  statusToggle.current = (source) => paneOpen.current ? closeActivity() : openTeam(source);
  const selectedStatus = shownTrace?.phase === 'live' ? liveStatuses.get(shownTrace.id)?.label : undefined;
  const openTeamJob = (job: TeamRoundJob) => {
    trigger.current = null;
    setTeamJobId(job.id);
    setTeamOpenFor(null);
    setSelection(traceForTeamJob(job, conv.id, job.turnId ? useStore.getState().liveTurns[job.turnId] : undefined,
      list.find((message) => message.id === job.messageId)));
  };
  // The coding CLIs' turns bill the user's plan and carry no cost, so this is the Claude spend (the same sum the cost cap uses).
  const spent = list.reduce((sum, m) => sum + (m.costUsd ?? 0), 0);
  const level = costLevel(spent, conv.maxCostUsd);

  return (
    <div className={guidedStep && !archived ? 'agent-work-shell guided-first-chat' : 'agent-work-shell'}>
    <main className="flex flex-col min-w-0 min-h-0 bg-surface">
      <header className="flex h-20 items-center justify-between px-5 shrink-0 border-b border-line">
        <div className="min-w-0">
          <div className="font-black text-heading leading-tight flex items-center gap-2">
            {conv.kind === 'group' ? (
              <><span className="text-ink-muted">#</span><span className="truncate">{conv.title}</span>
                {conv.taskId && conv.workspaceId && !archived && (
                  <Button appearance="plain" className="pill framed link min-w-0" onClick={() => void openTask(conv.taskId!, conv.workspaceId!)} data-tip="Open the task">
                    <Icon name="task" size={11} className="mr-1" /><span className="truncate">Task{task ? `: ${task.title}` : ''}</span>
                  </Button>
                )}
                {conv.isMain && <Pill className="framed">Main channel</Pill>}
                {talk && !archived && <Pill className="framed" data-tip="A discussion: no task card and no branch">Discussion</Pill>}
                {archived && <Pill className="framed" data-tip="Archived: read-only"><Icon name="archive" size={11} className="mr-1" />Archived</Pill>}</>
            ) : (
              <Button appearance="plain" className="flex items-center gap-3 min-w-0 agent-link" onClick={() => primary && openAgent(primary.id)} disabled={!primary} data-tip={primary ? `View ${primary.name}'s page` : undefined}>
                <AgentAvatar agent={primary} size={29} /><span className="truncate agent-link-name">{conv.title}</span>
              </Button>
            )}
          </div>
          <div className="text-ui truncate text-ink-muted mt-1">
            {!target && !onMinds && <Skeleton h={11} w={108} className="inline-block align-middle mr-2" />}
            {where && (
              <Button appearance="link" className={`quiet mr-2 ${target?.warning ? ' text-danger' : ''}`} data-tip={`${target!.cwd}${target!.warning ? `\n${target!.warning}` : ''}`} onClick={() => openDetails('about')}>
                <Icon name={whereIcon} size={12} className="inline -mt-0.5 mr-1" />{where}
              </Button>
            )}
            {onMinds && <span className="mr-2">Runs on HelloMinds</span>}
            {subtitle}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {(spent > 0 || conv.maxCostUsd != null) && (
            <Button appearance="plain" className={`pill framed num ${level === 'near' ? 'warn' : level === 'over' ? 'danger' : ''}`} onClick={() => openDetails('about')}
              data-tip={conv.maxCostUsd != null ? `Spent $${spent.toFixed(3)} of the $${conv.maxCostUsd.toFixed(2)} cost cap. Change the cap in Settings.` : `Spent so far: $${spent.toFixed(3)}. Set a cost cap in Settings.`}>
              ${spent.toFixed(2)}{conv.maxCostUsd != null && <span className="cap">&nbsp;/ ${conv.maxCostUsd.toFixed(2)}</span>}
            </Button>
          )}
          {(live || waves.length > 0 || pending.length > 0) && (
            <Button appearance="danger" onClick={() => void stopAll()} data-tip={conv.kind === 'group' ? 'Stop every agent here: abort the running turns, drop queued work, and deny pending approvals. To stop one agent, expand Agent status above the message box.' : 'Abort the running turn, drop queued work, and deny pending approvals'}><Icon name="stop" size={11} filled className="inline -mt-0.5 mr-1" />{conv.kind === 'group' ? 'Stop all' : 'Stop'}</Button>
          )}
          {conv.kind === 'group' && <Button className="inline-flex items-center gap-1" onClick={() => openMembers(conv.id)} data-tip="Members" aria-label={`Members: ${conv.members.length}`}><Icon name="user" size={12} />{conv.members.length}</Button>}
          {primary ? (
            <Button className="inline-flex items-center gap-1" aria-haspopup="menu"
              onClick={(e) => openMenuUnder(e.currentTarget, [
                { icon: 'user', label: 'View Profile', onSelect: () => openAgent(primary.id) },
                { icon: 'wrench', label: 'Edit Settings', onSelect: () => openDetails('about') },
                { icon: 'list-ul', label: 'Learn from this session', onSelect: () => learnFromSession(conv.id) },
              ])}>More<Icon name="chevron-down" size={14} /></Button>
          ) : (
            <Button onClick={() => openDetails('about')} className="inline-flex items-center" aria-label="Settings" data-tip="Settings"><Icon name="gear" size={14} /></Button>
          )}
        </div>
      </header>

      <div ref={scroller} onScroll={onScroll} className="flex-1 overflow-y-auto pt-5 pb-7">
        {!msgsLoaded ? <SkelMessages /> : (
        <motion.div key={activeId} {...variants(initial.current.skeleton ? fade : slideUp)}>
        {groups.length === 0 && (
          <div className="px-5 py-6">
            {conv.kind === 'direct' ? <AgentAvatar agent={primary} size={58} /> : <div className="msg-avatar channel-intro-avatar">#</div>}
            <h2 className="font-black text-title mt-3">{conv.kind === 'direct' ? conv.title : `# ${conv.title}`}</h2>
            <p className="text-ink-muted">
              {primary?.admin ? (
                <>This is your Manager. Tell it what you're building and it can set up a project, a team of agents and a channel. It also runs every channel, and asks you here when it's time to clean up old ones.</>
              ) : conv.kind === 'direct' ? (
                <>This is the very beginning of your conversation with <b>{conv.title}</b>.{primary && agentIntro(primary) && <> {agentIntro(primary)}</>}</>
              ) : planning ? (
                <>Ask a question, discuss an idea, or tell the Manager what work you need.</>
              ) : conv.mode === 'discuss' ? (
                <>This is the very beginning of <b>#{conv.title}</b>. It is in Discuss mode: say what's on your mind and every agent takes a turn on it, reading what the others said. Mention agents with @ to hear from just them.</>
              ) : conv.mode === 'plan' ? (
                <>This is the very beginning of <b>#{conv.title}</b>. It is in Plan mode: say what you need and <b>{adminOf(conv.members)?.name ?? 'the Manager'}</b> asks what's unclear and writes a plan. Once you approve it, the team carries it out.</>
              ) : (
                <>This is the very beginning of <b>#{conv.title}</b>. Just say what you need and <b>{adminOf(conv.members)?.name ?? 'the Manager'}</b> will assign it, or mention an agent with @ to talk to it directly.</>
              )}
            </p>
          </div>
        )}
        {groups.map((g) =>
          g.sender === 'system' ? (
            <div key={g.key}>
              {g.items.map((i) => {
                const offer = projectOfferOf(i);
                if (offer) return <ProjectOfferCard key={i.id} messageId={i.id} block={offer}
                  question={i.blocks.map((b) => (b.type === 'text' ? b.text : '')).join(' ').trim()} />;
                const report = taskReportOf(i);
                if (report) return <TaskReportCard key={i.id} messageId={i.id} block={report} />;
                const work = i.blocks.find((block) => block.type === 'work_link');
                if (work) return <WorkChannelCard key={i.id} messageId={i.id} link={work} text={i.text}
                  channel={conversations.find((c) => c.id === work.conversationId)} />;
                if (i.kind === 'summary') return (
                  <div key={i.id} id={`msg-${i.id}`} className="summary-divider" role="separator">
                    <span className="summary-line" />
                    <Button appearance="plain" className="summary-label" onClick={() => openDetails('summary')} data-tip={i.text}>Summarized up to here · View summary</Button>
                    <span className="summary-line" />
                  </div>
                );
                if (i.kind === 'handover') return (
                  <div key={i.id} id={`msg-${i.id}`} className="text-center text-ui py-2 text-ink-muted">
                    {i.text} <Button appearance="link" onClick={() => openDetails('summary')}>View summary</Button>
                  </div>
                );
                return <div key={i.id} className="text-center text-ui py-2 text-ink-muted"><SystemNote text={i.blocks.map((b) => (b.type === 'text' ? b.text : '')).join(' ')} /></div>;
              })}
            </div>
          ) : (
            g.items.map((item, idx) => {
              const finished = item.more ? undefined : tracedMessages.get(item.messageId ?? item.id);
              const row = <MessageRow key={item.id} group={g} item={item} first={idx === 0} agent={g.agentId ? agentById.get(g.agentId) : undefined} highlighted={item.id === highlightId} memberNames={memberNames} waiting={waitingAsks.has(item.id)} pinned={pinnedIds.has(item.id)}
                continues={idx < g.items.length - 1} previewed={previewed}
                project={projectOf?.has(item.messageId ?? item.id) ? { id: projectOf.get(item.messageId ?? item.id) ?? null } : undefined}
                teamSetupId={item.id === teamOfferId && guidedStep === 'team' ? conv.id : undefined}
                starterMembers={item.id === teamOfferId ? starterMain?.members : undefined}
                activeTeamProposalId={!projectTeam?.opened && !projectTeam?.decision ? projectTeam?.id : undefined}
                chosenProjectTeam={item.id === projectTeam?.id ? projectTeam?.decision?.agentIds : undefined}
                onActivity={finished ? activityFor(item.messageId ?? item.id) : undefined} />;
              if (item.id === workPromptId) return <Fragment key={item.id}>
                {fresh(item.id) ? <motion.div {...variants(slideUp)}>{row}</motion.div> : row}
                <div className="guided-row"><WorkCard key={conv.id} conversationId={conv.id} /></div>
              </Fragment>;
              return fresh(item.id) ? <motion.div key={item.id} {...variants(slideUp)}>{row}</motion.div> : row;
            })
          ),
        )}
        {!archived && guidedStep === 'name' && <div className="guided-row">
          <GuidedSetup key={conv.id} conversationId={conv.id} step="name" />
        </div>}
        {conv.kind === 'direct' && <DirectTyping turns={lives.filter((turn) => !waitingFor.has(turn.agentId) && !pending.some((approval) => approval.agentId === turn.agentId))} agent={primary} scripted={!!typingReplyId} />}
        <AnimatePresence initial={false}>
          {pending.map((a) => <motion.div key={a.id} {...variants(slideUp)}><ApprovalCard approval={a} agent={agentById.get(a.agentId)} /></motion.div>)}
        </AnimatePresence>
        </motion.div>
        )}
        <div ref={bottom} />
      </div>

      {archived ? (
        <div className="archived-bar" role="status">
          <Icon name="archive" size={14} />
          <span className="min-w-0 flex-1">This channel is archived, so it's read-only.{conv.taskId ? ' Its task card is archived too.' : ''}</span>
        </div>
      ) : <>
        {conv.kind === 'group' && !conv.isMain && conv.taskId && <ChannelArchiveOffer channel={conv} taskStatus={task?.status} />}
        <PinnedQuestions items={pinned} askable={!primary || ENGINES[primary.engine].approvals} />
        {conv.members.map((m) => <SwitchNotice key={m.id} agent={m} here={conv.id} focusNext={() => composer.focus?.()} />)}
        <ContextTip kind="memory" scope={conv.id} ready={list.some((message) =>
          (message.sender === 'system' && /updated team memory:/.test(message.text)) ||
          message.blocks.some((b) => b.type === 'file_changes' && b.files.some(({ path }) => /(?:^|\/)MEMORY\.md$/.test(path)))
        )} />
        <TipCard conv={conv} hasApproval={pending.length > 0} folder={target ? shorten(target.cwd) : null} />
        <AgentStatusBar key={conv.id} conversationId={conv.id} direct={conv.kind === 'direct'} orchestratorId={conv.orchestratorId}
          turns={lives} waves={waves} agents={agentById} approvals={pending} waiting={waitingFor} selected={shownTrace} onOpen={openActivity} onOpenTeam={openTeam} />
        {primary && ENGINES[primary.engine].localFiles && <ProjectChip conv={conv} />}
        {planning && conv.workspaceId && <TodoBars projects={[{ id: conv.workspaceId, name: workspaces.find((w) => w.id === conv.workspaceId)?.name ?? 'this project' }]} />}
        {/* A channel with no project stays in Discuss mode, with no picker. A planning channel (#general or a created one) shows
            Discuss and Plan, with Build greyed out (it is read-only). Work channels and DMs have their own set. */}
        <Composer key={`composer-${conv.id}`} conversationId={conv.id} name={conv.kind === 'group' ? `#${conv.title}` : conv.title} members={conv.members} isGroup={conv.kind === 'group'}
          branch={branch ? { name: branch, worktreePath } : undefined}
          projects={primary && ENGINES[primary.engine].localFiles ? workspaces : undefined}
          mode={!talk || planning ? effectiveMode(conv) : undefined} planning={planning}
          onMode={(mode) => updateLimits(conv.id, { mode }).catch((e: unknown) => useStore.setState({ error: e instanceof Error ? e.message : String(e) }))} />
      </>}
    </main>
    <SidePane>{teamOpen ? (
      <TeamMap round={mapRound} conversationId={conv.id} cwd={target?.cwd ?? null} replyBlocks={replyBlocks} members={conv.members} managerId={conv.kind === 'group' ? conv.orchestratorId ?? null : null} profile={profile} agents={agentById} liveStatuses={liveStatuses} edited={editedByAgent(list)}
        returnTo={returnTo} onActivity={openTeamJob} onClose={closeActivity} />
    ) : shownTrace && (
      <AgentActivityPanel key={teamJobId ?? shownTrace.id} trace={shownTrace} agent={agentById.get(shownTrace.agentId)} liveStatus={selectedStatus}
        canStop={conv.kind === 'direct' || shownTrace.agentId !== conv.orchestratorId}
        onClose={closeActivity} onBackToTeam={() => openTeam(undefined, shownTrace.agentId)}
        onOpenChannelChanges={conv.kind === 'group' && !conv.isMain && workspaces.some((workspace) => workspace.id === conv.workspaceId && workspace.isGit)
          ? () => openDetails('changes', conv.id) : undefined} />
    )}</SidePane>
    </div>
  );
}

/** The chat before the app has its conversations: a header, grey messages and the message box's outline. */
function ChatSkeleton() {
  return (
    <main className="flex flex-col min-w-0 min-h-0 bg-surface" aria-busy="true">
      <header className="flex items-center gap-3 px-5 shrink-0 border-b border-line h-20" aria-hidden>
        <Skeleton w={29} h={29} shape="md" />
        <span className="flex flex-col gap-2 flex-1"><Skeleton h={14} w={162} /><Skeleton h={10} w={252} /></span>
        <Skeleton h={29} w={76} shape="md" />
      </header>
      <div className="flex-1 overflow-hidden pt-5 pb-7 flex flex-col"><SkelMessages count={6} /></div>
      <div className="composer" aria-hidden><div className="p-3 flex flex-col gap-3"><Skeleton h={13} w="30%" /><Skeleton h={18} w="100%" /></div></div>
    </main>
  );
}

function WorkChannelCard({ messageId, link, text, channel }: {
  messageId: string; link: Extract<MessageBlock, { type: 'work_link' }>; text: string; channel?: ConversationWithMembers;
}) {
  const [error, setError] = useState(false);
  const title = channel?.title ?? link.title ?? /\[#([^\]\n]+)\]\(#\/c\//.exec(text)?.[1];
  const heading = channel?.branch ? 'Branch channel created' : 'Work channel created';
  // In the message column, under the Manager's reply, so the card lines up with its text (`.guided-row`'s grid).
  return <div id={`msg-${messageId}`} className="guided-row">
    <Card as="article" large aria-label={heading} className="col-start-2 max-w-md p-4 shadow-[var(--shadow-card)]">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
          <Icon name="branch" size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-ui font-bold text-ink-muted">{heading}</p>
          {title && <h3 className="break-words text-lead font-black">#{title}</h3>}
          <div className="mt-3">
            {channel ? <Button appearance="primary" type="button" onClick={() => {
              setError(false);
              void useStore.getState().showInChat(channel.id, null).catch(() => setError(true));
            }}>Open channel</Button> : <p className="text-ui text-ink-muted">Channel unavailable</p>}
            {error && <p className="mt-2 text-ui text-danger" role="alert">Could not open the channel. Try again.</p>}
          </div>
        </div>
      </div>
    </Card>
  </div>;
}

/** System notes remain plain text except for the app’s own channel links. */
function SystemNote({ text }: { text: string }) {
  const bits = text.split(/(\[[^\]\n]+\]\(#\/c\/[\w-]+\))/);
  return <>{bits.map((part, i) => {
    const link = /^\[([^\]\n]+)\]\((#\/c\/[\w-]+)\)$/.exec(part);
    return link ? <a key={i} className="link-btn" href={link[2]}>{link[1]}</a> : part;
  })}</>;
}

function ChannelArchiveOffer({ channel, taskStatus }: { channel: ConversationWithMembers; taskStatus?: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    setReady(false);
    const check = () => { void api.archiveOffer(channel.id, abort.signal).then(({ ready }) => {
      if (!abort.signal.aborted) setReady(ready);
    }).catch(() => { /* An offline or unavailable PR will be checked again. */ }); };
    check();
    const timer = setInterval(check, 20_000);
    return () => { abort.abort(); clearInterval(timer); };
  }, [channel.id, taskStatus]);
  return ready ? <div className="archived-bar" role="status">
    <Icon name="archive" size={14} />
    <span className="flex-1">Work is complete. This channel is ready to archive.</span>
    <Button appearance="primary" onClick={() => void archiveItem({ conversationId: channel.id }, `#${channel.title}`)}>Archive</Button>
  </div> : null;
}
