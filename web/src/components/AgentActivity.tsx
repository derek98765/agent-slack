import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { type Agent, type Approval, type LiveTurn, type MessageBlock } from 'shared';
import { type ActivityTrace, hasWorkTrace, liveAgentStatus, traceForTurn } from '../agentActivity.ts';
import { useStore } from '../store.ts';
import { listItem } from '../motion.ts';
import { AgentAvatar } from './Avatar.tsx';
import TabMark from './TabMark.tsx';
import Icon from './Icon.tsx';
import Diff from './Diff.tsx';
import { ToolCallRow } from './ToolCallRow.tsx';
import { Button, IconButton, Tabs } from './ui/Controls.tsx';
import '../agent-activity.css';

interface StatusProps {
  conversationId: string;
  direct: boolean;
  orchestratorId?: string | null;
  turns: LiveTurn[];
  waves: string[][];
  agents: Map<string, Agent>;
  approvals: Approval[];
  waiting: Map<string, 'question' | 'plan'>;
  selected: ActivityTrace | null;
  onOpen: (trace: ActivityTrace, trigger: HTMLElement) => void;
  onOpenTeam?: (trigger: HTMLElement) => void;
}

export function AgentStatusBar({ conversationId, direct, orchestratorId, turns, waves, agents, approvals, waiting, selected, onOpen, onOpenTeam }: StatusProps) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const stop = useStore((s) => s.stopAgent);
  const labelFor = (id: string) => agents.get(id)?.name ?? 'Agent';
  const active = turns.map((turn) => ({ trace: traceForTurn(turn), status: liveAgentStatus(turn, approvals, waiting.get(turn.agentId), turn.agentId === orchestratorId && !direct) }))
    .filter(({ trace, status }) => !direct || status.waiting || hasWorkTrace(trace.blocks));
  const working = active.filter(({ status }) => !status.waiting).length;
  const waitingCount = active.length - working;
  const queued = waves.reduce((n, wave) => n + wave.length, 0);
  const hasStatus = active.length > 0 || queued > 0;
  // Nothing running, queued or waiting: the bar goes. Status stays in the channel's header.
  if (!hasStatus) return null;
  const headline = working ? `${working} agent${working === 1 ? '' : 's'} working` : waitingCount ? `${waitingCount} waiting for you` : `${queued} queued`;
  const subline = working && waitingCount ? `${waitingCount} waiting for you` : null;
  // Queued agents have no face in the stack, so the line says how many are up next.
  const upNext = (working || waitingCount) && queued ? `${queued} up next` : null;
  // The faces are who the headline counts: the agents at work (or waiting for you); queued ones only when nobody is.
  const participants = [...new Set(active.length ? active.map(({ trace }) => trace.agentId) : waves.flat())];

  return (
    <section className="agent-work" aria-label="Agent status">
      <div className="agent-work-head">
      {hasStatus && <Button type="button" appearance="plain" className="agent-work-toggle" aria-expanded={expanded} aria-controls={detailsId}
        onClick={() => setExpanded((open) => !open)}>
        <span className="agent-work-avatars avatar-stack" aria-hidden="true">
          {participants.slice(0, 4).map((id) => <span key={id}><AgentAvatar agent={agents.get(id)} size={25} /></span>)}
        </span>
        <span className="agent-work-summary" aria-live="polite">
          <strong>{headline}</strong>
          {subline && <span className="agent-work-waiting">{subline}</span>}
          {upNext && <span className="agent-work-next">{upNext}</span>}
        </span>
        {working > 0 && <span className="agent-work-spinner spinner small" aria-hidden="true" />}
        <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={14} className="agent-work-chevron" />
      </Button>}
      {onOpenTeam && <Button type="button" appearance="plain" className="agent-work-team" onClick={(e) => onOpenTeam(e.currentTarget)}>
        <Icon name="users" size={14} />View details
      </Button>}
      </div>
      <div id={detailsId} className="agent-work-details" hidden={!expanded || !hasStatus}>
        {active.length > 0 && (
          <ul className="agent-work-rows">
            {active.map(({ trace, status }) => (
              <li key={trace.id} className="agent-work-row" data-waiting={status.waiting || undefined}>
                <Button appearance="plain" type="button" className="agent-work-select" aria-current={selected?.id === trace.id || undefined}
                  onClick={(e) => onOpen(trace, e.currentTarget)}>
                  <AgentAvatar agent={agents.get(trace.agentId)} size={25} />
                  <span className="agent-work-row-copy">
                    <strong className="truncate">{labelFor(trace.agentId)}</strong>
                    {trace.task && <span className="agent-work-task truncate">{trace.task}</span>}
                    <span className="agent-work-action truncate">{status.label}</span>
                  </span>
                  <Icon name="chevron-right" size={14} />
                </Button>
                {(direct || trace.agentId !== orchestratorId) && (
                  <IconButton type="button" className="agent-work-stop" onClick={() => void stop(trace.agentId, conversationId)}
                    aria-label={`Stop ${labelFor(trace.agentId)}`} data-tip={`Stop only ${labelFor(trace.agentId)}`}>
                    <Icon name="stop" size={13} />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
        )}
        {queued > 0 && <p className="agent-work-next"><strong>Next</strong> {waves.map((wave) => wave.map(labelFor).join(' & ')).join(', then ')}</p>}
      </div>
    </section>
  );
}

export function DirectTyping({ turns, agent, scripted }: { turns: LiveTurn[]; agent?: Agent; scripted?: boolean }) {
  if (!scripted && !turns.some((turn) => !hasWorkTrace(turn.blocks) && (!turn.blocks.length || turn.liveText.trim()))) return null;
  return (
    <div className="live-row" role="status" aria-label={`${agent?.name ?? 'Agent'} is typing`}>
      <AgentAvatar agent={agent} size={25} />
      <div className="live-bubble" aria-hidden="true"><span className="dots"><i /><i /><i /></span></div>
    </div>
  );
}

function elapsedTime(iso: string | undefined, end: string | undefined, now: number): string | null {
  if (!iso || !Number.isFinite(Date.parse(iso)) || (end && !Number.isFinite(Date.parse(end)))) return null;
  const seconds = Math.floor(Math.max(0, (end ? Date.parse(end) : now) - Date.parse(iso)) / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

const phaseLabel: Record<ActivityTrace['phase'], string> = {
  live: 'Working', queued: 'Queued', skipped: 'Skipped', done: 'Done', stopped: 'Stopped', failed: 'Failed', unavailable: 'No longer running',
};

type ActivityResult = Extract<MessageBlock, { type: 'tool_result' }>;
/** A tool row or step: one that arrives while the panel is open slides in (`listItem`); the ones already there when it
 *  opened, and the history of a finished turn, show at once. Always the same wrapper, so a row never remounts. */
function TraceRow({ fresh, children }: { fresh: boolean; children: ReactNode }) {
  return <motion.div className="agent-trace-row" variants={listItem} initial={fresh ? 'initial' : false} animate="animate">{children}</motion.div>;
}

function TraceBlocks({ traceId, blocks, liveText }: { traceId: string; blocks: MessageBlock[]; liveText?: string }) {
  const results = new Map(blocks.filter((block): block is ActivityResult => block.type === 'tool_result').map((block) => [block.toolUseId, block]));
  const keyOf = (block: MessageBlock, i: number) => (block.type === 'tool_use' ? block.id : `${i}`);
  // What the trace held when the panel opened on it: only rows added after that are new.
  const seen = useRef<{ id: string; keys: Set<string> } | null>(null);
  if (seen.current?.id !== traceId) seen.current = { id: traceId, keys: new Set(blocks.map(keyOf)) };
  const known = seen.current.keys;
  return (
    <div className="agent-trace-timeline">
      {blocks.map((block, i) => {
        const fresh = !known.has(keyOf(block, i));
        if (block.type === 'tool_use') return <TraceRow key={block.id} fresh={fresh}><ToolCallRow call={{ use: block, result: results.get(block.id) }} /></TraceRow>;
        if (block.type === 'question') return <TraceRow key={i} fresh={fresh}><p className="agent-trace-step"><Icon name="chat" size={14} /><strong>Asked a question</strong></p></TraceRow>;
        if (block.type === 'plan') return <TraceRow key={i} fresh={fresh}><div className="agent-trace-plan"><strong>Plan</strong><TraceText text={block.plan} /></div></TraceRow>;
        if (block.type === 'update') return <TraceRow key={i} fresh={fresh}>{block.kind === 'plan'
          ? <div className="agent-trace-plan"><strong>Plan</strong><TraceText text={block.text} /></div>
          : <div className="agent-trace-step"><Icon name="check-circle" size={14} /><TraceText text={block.text} /></div>}</TraceRow>;
        if (block.type === 'text' && block.text.trim()) return <TraceText key={i} text={block.text} />;
        return null;
      })}
      {liveText?.trim() && <TraceText text={liveText} />}
    </div>
  );
}

function TraceText({ text }: { text: string }) {
  return <div className="msg-body agent-trace-message"><ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown></div>;
}

function TraceChanges({ trace, mind, onOpenChannelChanges }: { trace: ActivityTrace; mind: boolean; onOpenChannelChanges?: () => void }) {
  const [expanded, setExpanded] = useState(new Map<string, boolean>());
  const id = useId();
  const changes = trace.blocks.filter((block) => block.type === 'file_changes').at(-1);
  const files = changes?.files ?? [];
  const pending = trace.phase === 'live' || trace.phase === 'queued';
  let empty = 'No file changes were recorded for this turn.';
  if (changes?.omitted) empty = 'No file changes could be attributed to this agent.';
  else if (changes?.truncated) empty = 'The changes were too large to show here.';
  else if (!changes && mind) empty = 'This Mind works on HelloMinds and has no local file changes.';
  else if (!changes && pending) empty = 'File changes will appear when this turn finishes.';

  return (
    <>
      {onOpenChannelChanges && <Button type="button" appearance="link" className="agent-changes-link" onClick={onOpenChannelChanges}>
        Open channel code changes<Icon name="chevron-right" size={13} />
      </Button>}
      {files.length ? <div className="agent-changes-files">
        {files.map(({ path, patch }, i) => {
          const open = expanded.get(path) ?? i === 0;
          const contentId = `${id}-${i}`;
          return (
            <div className="chg-file" key={path}>
              <Button appearance="plain" type="button" aria-expanded={open} aria-controls={contentId}
                onClick={() => setExpanded((old) => new Map(old).set(path, !open))}>
                <Icon name={open ? 'chevron-down' : 'chevron-right'} size={13} />
                <span className="agent-changes-path">{path}</span>
              </Button>
              <div id={contentId} hidden={!open}>{open && <Diff chunk={patch} />}</div>
            </div>
          );
        })}
      </div> : <p className="agent-trace-empty" role="status">{empty}</p>}
      {changes?.truncated && (files.length > 0 || changes.omitted) && <p className="agent-changes-note">Large changes were shortened.</p>}
      {changes?.omitted && files.length > 0 && <p className="agent-changes-note">Some edits could not be attributed to this agent.</p>}
    </>
  );
}

const traceTabs = ['activity', 'changes'] as const;

export function AgentActivityPanel({ trace, agent, liveStatus, canStop, onClose, onBackToTeam, onOpenChannelChanges }: {
  trace: ActivityTrace;
  agent?: Agent;
  liveStatus?: string;
  canStop: boolean;
  onClose: () => void;
  onBackToTeam?: () => void;
  onOpenChannelChanges?: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const followsTail = useRef(true);
  const headingId = useId();
  const tabId = useId();
  const [tab, setTab] = useState<(typeof traceTabs)[number]>('activity');
  const [now, setNow] = useState(Date.now);
  const stop = useStore((s) => s.stopAgent);
  const live = trace.phase === 'live';
  const name = agent?.name ?? 'Agent';

  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  useLayoutEffect(() => { heading.current?.focus(); }, []);
  useLayoutEffect(() => {
    const el = scroll.current;
    if (tab === 'activity' && el && followsTail.current) el.scrollTop = el.scrollHeight;
  }, [tab, trace.id, trace.blocks, trace.liveText]);
  const duration = elapsedTime(trace.startedAt, trace.endedAt, now);
  return (
    <aside className="agent-trace" aria-labelledby={headingId} onKeyDown={(e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); onClose(); }
    }}>
      <header className="agent-trace-header">
        {onBackToTeam && <Button compact type="button" appearance="link" className="agent-trace-back" onClick={onBackToTeam}>
          <Icon name="chevron-left" size={13} />Status
        </Button>}
        <div className="agent-trace-agent">
          <AgentAvatar agent={agent} size={29} />
          <div className="agent-trace-identity">
            <h2 id={headingId} tabIndex={-1} ref={heading}>{name}</h2>
            <p className="agent-trace-meta" data-phase={trace.phase}>
              <span role="status">{live ? liveStatus ?? phaseLabel.live : phaseLabel[trace.phase]}</span>
              {duration && <span> · {duration}</span>}
            </p>
          </div>
          {live && canStop && (
            <Button type="button" appearance="danger" compact className="agent-trace-stop" onClick={() => void stop(trace.agentId, trace.conversationId)}>Stop</Button>
          )}
          <IconButton type="button" className="agent-trace-close" aria-label="Close activity" data-tip="Close activity" onClick={onClose}>
            <Icon name="x" size={14} />
          </IconButton>
        </div>
        {trace.task && <p className="agent-trace-task">{trace.task}</p>}
      </header>
      <Tabs appearance="plain" role="tablist" aria-label="Agent work" className="agent-trace-section agent-trace-tabs"
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault();
          const next = e.key === 'Home' ? 'activity' : e.key === 'End' ? 'changes' : tab === 'activity' ? 'changes' : 'activity';
          setTab(next);
          e.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
        }}>
        {traceTabs.map((name) => <Button key={name} type="button" appearance="plain" data-tab={name} role="tab"
          id={`${tabId}-tab-${name}`} aria-controls={`${tabId}-panel-${name}`} aria-selected={tab === name}
          tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)}>
          {name === 'activity' ? 'Activity' : 'Changes'}
          {tab === name && <TabMark id={`trace-${tabId}`} />}
        </Button>)}
      </Tabs>
      <div id={`${tabId}-panel-activity`} role="tabpanel" aria-labelledby={`${tabId}-tab-activity`} tabIndex={0}
        className="agent-trace-scroll tab-pane" hidden={tab !== 'activity'} ref={scroll} onScroll={(e) => {
          const el = e.currentTarget;
          followsTail.current = el.scrollHeight - el.clientHeight - el.scrollTop <= 12;
        }}>
        {agent?.engine === 'minds' && <p className="agent-trace-empty">This Mind works on HelloMinds.</p>}
        <TraceBlocks traceId={trace.id} blocks={trace.blocks} liveText={trace.liveText} />
        {!trace.blocks.some((block) => block.type === 'tool_use' || block.type === 'plan' || block.type === 'question'
          || block.type === 'update' || (block.type === 'text' && block.text.trim())) && !trace.liveText?.trim() && agent?.engine !== 'minds' && (
          <p className="agent-trace-empty">{live || trace.phase === 'queued' ? 'Activity will appear as the agent works.' : 'There are no recorded steps.'}</p>
        )}
        {trace.phase === 'failed' && trace.error && <p className="agent-trace-error">{trace.error}</p>}
      </div>
      <div id={`${tabId}-panel-changes`} role="tabpanel" aria-labelledby={`${tabId}-tab-changes`} tabIndex={0}
        className="agent-trace-scroll tab-pane" hidden={tab !== 'changes'}>
        <TraceChanges trace={trace} mind={agent?.engine === 'minds'} onOpenChannelChanges={onOpenChannelChanges} />
      </div>
    </aside>
  );
}
