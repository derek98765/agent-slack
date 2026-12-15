import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { onVacation, type Agent, type MessageBlock, type TeamRound, type TeamRoundJob, type UserProfile } from 'shared';
import { serverEventListeners, useStore } from '../store.ts';
import { activityFeed } from '../agentActivity.ts';
import { DUR, EASE_OUT, listItem } from '../motion.ts';
import { agentFiles } from '../files.ts';
import type { EditedSummary } from '../agentChanges.ts';
import FileCards from './FileCards.tsx';
import { AgentAvatar, UserAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { Button, Tabs } from './ui/Controls.tsx';

type PersonId = string | null;
type LiveStatus = { waiting: boolean; label: string };
type Point = { x: number; y: number };
type Pulse = { key: string; job: TeamRoundJob; inverse: boolean };

const FACE = 25;
/** You are the owner: a larger avatar than the agents', with no card around it. */
const FACE_YOU = 40;
/** Lines kept in view before the oldest ones are pushed out of the top. */
const FEED_LINES = 5;
const FEED_GLIDE = { layout: { duration: DUR.base, ease: EASE_OUT as unknown as [number, number, number, number] } };

/** What a working agent is doing, newest at the bottom like a chat: the older lines leave through the top. */
function LiveFeed({ turnId }: { turnId: string }) {
  const blocks = useStore((s) => s.liveTurns[turnId]?.blocks);
  const opened = useRef(true);
  useEffect(() => { opened.current = false; }, []);
  const lines = useMemo(() => activityFeed(blocks ?? []), [blocks]);
  if (!lines.length) return null;
  // A new line comes in at the bottom and the ones above glide up to make room (`layout`); the hidden ones go.
  return <span className="team-map-feed" data-overflow={lines.length > FEED_LINES || undefined}>
    {lines.slice(-(FEED_LINES + 1)).map((line) => <motion.span key={line.key} className="team-map-feed-line" data-kind={line.kind} data-state={line.state}
      layout="position" transition={FEED_GLIDE} variants={listItem} initial={opened.current ? false : 'initial'} animate="animate">
      {line.kind === 'done' || line.state === 'ok' ? <Icon name="check" size={11} /> : line.state === 'error' ? <Icon name="x-circle" size={11} /> : line.state === 'running' ? <span className="team-map-feed-dot" /> : null}
      <span className="truncate">{line.text}</span>
    </motion.span>)}
  </span>;
}

function currentJobs(jobs: TeamRoundJob[]): Map<string, TeamRoundJob> {
  const current = new Map<string, TeamRoundJob>();
  for (const job of jobs) {
    if (current.get(job.agentId)?.phase === 'working' && job.phase === 'queued') continue;
    current.set(job.agentId, job);
  }
  return current;
}

function pathBetween(from: Point, to: Point, lane: number): string {
  const bend = Math.max(4, from.x - 12 - lane * 6);
  const mid = (from.y + to.y) / 2;
  return `M${from.x} ${from.y} C${bend} ${from.y} ${bend} ${from.y} ${bend} ${mid} S${bend} ${to.y} ${to.x} ${to.y}`;
}

function useTeamPulses(round: TeamRound): [Pulse[], (key: string) => void] {
  const reduced = useReducedMotion();
  const seen = useRef(round);
  const [pulses, setPulses] = useState<Pulse[]>([]);
  const remove = (key: string) => setPulses((old) => old.filter((pulse) => pulse.key !== key));
  useEffect(() => {
    if (reduced) setPulses([]);
    const listen: Parameters<typeof serverEventListeners.add>[0] = (event) => {
      if (event.type === 'turn.snapshot') {
        const replacement = event.teamRounds?.find((item) => item.conversationId === round.conversationId);
        if (replacement) seen.current = replacement;
        setPulses([]);
        return;
      }
      if (event.type !== 'team.round' || event.round.conversationId !== round.conversationId) return;
      const previous = seen.current.id === event.round.id ? new Map(seen.current.jobs.map((job) => [job.id, job])) : new Map();
      seen.current = event.round;
      if (reduced) return;
      const next = event.round.jobs.flatMap((job): Pulse[] => {
        if (job.fromAgentId === job.agentId) return [];
        const old = previous.get(job.id);
        if (job.phase === 'done' && job.returnedAt && job.returnedAt !== old?.returnedAt) return [{ key: `${job.id}:return`, job, inverse: true }];
        if (job.phase === 'working' && job.handedAt && job.handedAt !== old?.handedAt) return [{ key: `${job.id}:handoff`, job, inverse: false }];
        return [];
      });
      const canAnimate = new Set(event.round.jobs.filter((job) => job.phase === 'working' || job.phase === 'done').map((job) => job.id));
      setPulses((active) => [...active.filter((pulse) => canAnimate.has(pulse.job.id) && !next.some((other) => other.job.id === pulse.job.id)), ...next]);
    };
    serverEventListeners.add(listen);
    return () => { serverEventListeners.delete(listen); };
  }, [round.conversationId, reduced]);
  return [reduced ? [] : pulses, remove];
}

function statusFor(job: TeamRoundJob, live: LiveStatus | undefined, name: (id: PersonId) => string): { key: string; label: string } {
  switch (job.phase) {
    case 'working': return live?.waiting ? { key: 'waiting-user', label: live.label } : { key: 'working', label: 'Working' };
    case 'queued': return {
      key: 'queued',
      label: job.waitingFor.length ? `Waiting for ${job.waitingFor.map(name).join(', ')}` : 'Queued',
    };
    case 'done': return { key: 'done', label: 'Done' };
    case 'stopped': return { key: 'stopped', label: 'Stopped' };
    case 'failed': return { key: 'failed', label: 'Failed' };
    case 'skipped': return { key: 'skipped', label: 'Skipped' };
  }
}

/** "Edited 2 files +11 −11": what the agent's last turn changed. The numbers count every file with a text diff. */
function EditedCard({ summary }: { summary: EditedSummary | undefined }) {
  if (!summary) return null;
  return <span className="team-map-edited">
    <span className="team-map-edited-icon"><Icon name="file-text" size={12} /></span>
    <strong>Edited {summary.files} {summary.files === 1 ? 'file' : 'files'}</strong>
    {summary.lines && <span className="team-map-edited-lines"><span className="chg-add">+{summary.lines.added}</span> <span className="chg-del">−{summary.lines.removed}</span></span>}
  </span>;
}

/** A card says only Working or Available: working includes waiting for the user's answer; everything else is available. */
const busy = (key: string) => key === 'working' || key === 'waiting-user';

interface GraphProps {
  round: TeamRound;
  profile: UserProfile;
  agents: Map<string, Agent>;
  liveStatuses: Map<string, LiveStatus>;
  /** What each agent's latest reply edited, shown on its card once it is not working. */
  edited: Map<string, EditedSummary>;
  returnTo?: string;
  onActivity: (job: TeamRoundJob) => void;
  /** Nobody has work: the round is the channel's team, and every agent says it has none. */
  idle?: boolean;
}

/** You, the Manager and the round's agents, joined by who handed work to whom. */
function TeamGraph({ round, profile, agents, liveStatuses, edited, returnTo, onActivity, idle = false }: GraphProps) {
  const statusOf = (job: TeamRoundJob) => idle ? { key: 'idle', label: 'No task in progress' }
    : statusFor(job, job.turnId ? liveStatuses.get(job.turnId) : undefined, name);
  const graph = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<PersonId, HTMLElement>());
  const [locations, setLocations] = useState(new Map<PersonId, Point>());
  const [pulses, removePulse] = useTeamPulses(round);
  const jobs = useMemo(() => currentJobs(round.jobs), [round.jobs]);
  const actors: PersonId[] = [null, ...new Set([
    ...(round.coordinatorId ? [round.coordinatorId] : []), ...jobs.keys(),
  ])];
  const actorKey = JSON.stringify(actors);
  const name = (agentId: PersonId) => agentId === null ? profile.displayName.trim() || 'You' : agents.get(agentId)?.name ?? 'Agent';
  const refFor = (agentId: PersonId) => (el: HTMLElement | null) => {
    if (el) nodes.current.set(agentId, el);
    else nodes.current.delete(agentId);
  };
  useLayoutEffect(() => {
    if (returnTo && nodes.current.has(returnTo)) nodes.current.get(returnTo)?.focus();
  }, [returnTo]);
  useLayoutEffect(() => {
    const el = graph.current;
    if (!el) return;
    const measure = () => {
      const outer = el.getBoundingClientRect();
      const next = new Map([...nodes.current].map(([key, node]) => {
        // Lines meet a card at its avatar, which sits at the card's top.
        const box = node.getBoundingClientRect();
        const face = node.querySelector('.team-map-avatar')?.getBoundingClientRect() ?? box;
        return [key, { x: box.left - outer.left, y: face.top - outer.top + face.height / 2 }] as const;
      }));
      setLocations(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    nodes.current.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [actorKey]);

  const laneFor = (agentId: PersonId) => Math.max(0, actors.indexOf(agentId)) % 4;
  const pathFor = (source: PersonId, target: string) => {
    const from = locations.get(source);
    const to = locations.get(target);
    return from && to && source !== target ? pathBetween(from, to, laneFor(source)) : undefined;
  };
  return (
        <div className="team-map-graph" ref={graph}>
          <svg className="team-map-lines" aria-hidden="true">
            {[...jobs.values()].map((job) => {
              const path = pathFor(job.fromAgentId, job.agentId);
              const status = statusOf(job);
              return path && <path key={job.id} data-phase={status.key} d={path} />;
            })}
          </svg>
          {pulses.map((pulse) => {
            const path = pathFor(pulse.job.fromAgentId, pulse.job.agentId);
            return path && <span key={pulse.key} className="team-map-pulse" data-inverse={pulse.inverse || undefined} aria-hidden="true"
              style={{ offsetPath: `path("${path}")` }} onAnimationEnd={() => removePulse(pulse.key)} />;
          })}
          {actors.map((actorId) => {
            const job = actorId ? jobs.get(actorId) : undefined;
            const status = job ? statusOf(job) : undefined;
            const size = actorId === null ? FACE_YOU : FACE;
            // An agent on vacation takes no work, so it reads "Not available" with a grey dot.
            const state = status && busy(status.key) ? 'working' : onVacation(actorId ? agents.get(actorId) : undefined) ? 'away' : 'idle';
            const face = <span className="team-map-avatar" data-phase={status?.key} style={{ width: size, height: size }}>
              {actorId === null ? <UserAvatar profile={profile} size={size} /> : <AgentAvatar agent={agents.get(actorId)} size={size} />}
            </span>;
            const copy = <span className="team-map-node-copy">
              <strong>{name(actorId)}</strong>
              {status && <span className="team-map-status" data-state={state}>
                <span className="team-map-dot" aria-hidden="true" />{state === 'working' ? 'Working' : state === 'away' ? 'Not available' : 'Available'}
              </span>}
              {job?.phase === 'working' && job.turnId && <LiveFeed turnId={job.turnId} />}
            </span>;
            const result = actorId && (status?.key === 'idle' || status?.key === 'done') ? <EditedCard summary={edited.get(actorId)} /> : null;
            return job && !idle ? <Button key={actorId} ref={refFor(actorId)} type="button" appearance="plain" className="team-map-node team-map-pick"
              onClick={() => onActivity(job)} aria-description={`Assigned by ${name(job.fromAgentId)}${job.task ? `: ${job.task}` : ''}`}>
              {face}{copy}<Icon name="chevron-right" size={13} />{result}
            </Button>
              : <div key={actorId ?? 'you'} ref={refFor(actorId)} className={actorId === null ? 'team-map-node team-map-you' : 'team-map-node'}>{face}{copy}{result}</div>;
          })}
        </div>
  );
}

const TABS = ['status', 'files'] as const;
type Tab = (typeof TABS)[number];

interface Props extends Omit<GraphProps, 'round' | 'idle'> {
  /** The channel's latest round of handed-out work; none before the Manager has handed any out. */
  round: TeamRound | undefined;
  conversationId: string;
  cwd: string | null;
  /** Every agent reply's blocks in the conversation, newest first: the files they wrote come from here. */
  replyBlocks: MessageBlock[];
  /** The channel's agents and its Manager: the graph while nobody has work. */
  members: Agent[];
  managerId: string | null;
  onClose: () => void;
}

/** The channel's side panel: Status (who is doing what) and Files (what the agents made here). */
export default function TeamMap({ round, conversationId, cwd, replyBlocks, members, managerId, onClose, ...graph }: Props) {
  const id = useId();
  const [tab, setTab] = useState<Tab>('status');
  const tabs = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!graph.returnTo) tabs.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const written = useMemo(() => agentFiles(replyBlocks, cwd).filter((file) => file.written).length, [replyBlocks, cwd]);
  const idle = !round || round.jobs.every((job) => job.phase !== 'working' && job.phase !== 'queued');
  // While nobody has work, the graph is the channel's team as the Manager would hand work to it.
  const memberKey = members.map((member) => member.id).join(',');
  const team = useMemo((): TeamRound => {
    const manager = managerId && members.some((member) => member.id === managerId) ? managerId : null;
    const others = members.filter((member) => member.id !== manager);
    return {
      id: -1, conversationId, coordinatorId: manager,
      jobs: [
        ...(manager ? [{ id: `idle:${manager}`, agentId: manager, fromAgentId: null, waitingFor: [], phase: 'done' as const }] : []),
        ...others.map((member) => ({ id: `idle:${member.id}`, agentId: member.id, fromAgentId: manager, waitingFor: [], phase: 'done' as const })),
      ],
    };
  }, [conversationId, managerId, memberKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <aside className="agent-trace team-map" aria-label="Status" onKeyDown={(e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); onClose(); }
    }}>
      <header className="agent-trace-header team-map-head">
        <Tabs appearance="segmented" role="tablist" aria-label="Status panel" className="team-map-tabs" ref={tabs}
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
            e.preventDefault();
            const next: Tab = e.key === 'Home' ? 'status' : e.key === 'End' ? 'files' : tab === 'status' ? 'files' : 'status';
            setTab(next);
            e.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
          }}>
          {TABS.map((name) => <Button key={name} type="button" appearance="plain" data-tab={name} role="tab"
            id={`${id}-tab-${name}`} aria-controls={`${id}-panel-${name}`} aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)}>
            <Icon name={name === 'status' ? 'users' : 'file-text'} size={14} filled={name === 'status' && tab === name} />
            {name === 'status' ? 'Status' : 'Files'}
          </Button>)}
        </Tabs>
      </header>
      <div id={`${id}-panel-status`} role="tabpanel" aria-labelledby={`${id}-tab-status`} tabIndex={0}
        className="agent-trace-scroll team-map-scroll tab-pane" hidden={tab !== 'status'}>
        <TeamGraph round={idle || !round ? team : round} idle={idle} {...graph} />
      </div>
      <div id={`${id}-panel-files`} role="tabpanel" aria-labelledby={`${id}-tab-files`} tabIndex={0}
        className="agent-trace-scroll team-map-scroll tab-pane" hidden={tab !== 'files'}>
        {written ? <div className="team-map-files"><FileCards blocks={replyBlocks} cwd={cwd} conversationId={conversationId} limit={Infinity} writtenOnly /></div>
          : <div className="team-map-empty">
            <strong>No files yet</strong>
            <span>Documents, code and other files the agents make in this channel show up here.</span>
          </div>}
      </div>
    </aside>
  );
}
