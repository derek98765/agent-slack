import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { Agent, TeamRound, TeamRoundJob, UserProfile } from 'shared';
import { serverEventListeners, useStore } from '../store.ts';
import { activityFeed } from '../agentActivity.ts';
import { listItem } from '../motion.ts';
import { AgentAvatar, UserAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { Button, IconButton } from './ui/Controls.tsx';

type PersonId = string | null;
type LiveStatus = { waiting: boolean; label: string };
type Point = { x: number; y: number };
type Pulse = { key: string; job: TeamRoundJob; inverse: boolean };

const FACE = 25;
/** Lines kept in view before the oldest ones are pushed out of the top. */
const FEED_LINES = 6;

/** What a working agent is doing, newest at the bottom like a chat: the older lines leave through the top. */
function LiveFeed({ turnId }: { turnId: string }) {
  const blocks = useStore((s) => s.liveTurns[turnId]?.blocks);
  const opened = useRef(true);
  useEffect(() => { opened.current = false; }, []);
  const lines = useMemo(() => activityFeed(blocks ?? []), [blocks]);
  if (!lines.length) return null;
  return <span className="team-map-feed" data-overflow={lines.length > FEED_LINES || undefined}>
    {lines.map((line) => <motion.span key={line.key} className="team-map-feed-line" data-kind={line.kind} data-state={line.state}
      variants={listItem} initial={opened.current ? false : 'initial'} animate="animate">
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

interface Props {
  round: TeamRound;
  profile: UserProfile;
  agents: Map<string, Agent>;
  liveStatuses: Map<string, LiveStatus>;
  returnTo?: string;
  onActivity: (job: TeamRoundJob) => void;
  onClose: () => void;
}

export default function TeamMap({ round, profile, agents, liveStatuses, returnTo, onActivity, onClose }: Props) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const graph = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<PersonId, HTMLElement>());
  const [locations, setLocations] = useState(new Map<PersonId, Point>());
  const [pulses, removePulse] = useTeamPulses(round);
  const jobs = useMemo(() => currentJobs(round.jobs), [round.jobs]);
  const actors: PersonId[] = [null, ...new Set([
    ...(round.coordinatorId ? [round.coordinatorId] : []), ...jobs.keys(),
  ])];
  const actorKey = JSON.stringify(actors);
  const name = (agentId: PersonId) => agentId === null ? 'You' : agents.get(agentId)?.name ?? 'Agent';
  const refFor = (agentId: PersonId) => (el: HTMLElement | null) => {
    if (el) nodes.current.set(agentId, el);
    else nodes.current.delete(agentId);
  };
  useLayoutEffect(() => {
    if (!graph.current) return;
    if (returnTo && nodes.current.has(returnTo)) nodes.current.get(returnTo)?.focus();
    else heading.current?.focus();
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
    <aside className="agent-trace team-map" aria-labelledby={id} onKeyDown={(e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); onClose(); }
    }}>
      <header className="agent-trace-header team-map-head">
        <h2 id={id} ref={heading} tabIndex={-1}>Status</h2>
        <IconButton className="agent-trace-close" type="button" aria-label="Close status" data-tip="Close status" onClick={onClose}>
          <Icon name="x" size={14} />
        </IconButton>
      </header>
      <div className="agent-trace-scroll team-map-scroll">
        <div className="team-map-graph" ref={graph}>
          <svg className="team-map-lines" aria-hidden="true">
            {[...jobs.values()].map((job) => {
              const path = pathFor(job.fromAgentId, job.agentId);
              const status = statusFor(job, job.turnId ? liveStatuses.get(job.turnId) : undefined, name);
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
            const status = job ? statusFor(job, job.turnId ? liveStatuses.get(job.turnId) : undefined, name) : undefined;
            const face = <span className="team-map-avatar" data-phase={status?.key} style={{ width: FACE, height: FACE }}>
              {actorId === null ? <UserAvatar profile={profile} size={FACE} /> : <AgentAvatar agent={agents.get(actorId)} size={FACE} />}
            </span>;
            const copy = <span className="team-map-node-copy">
              <strong>{name(actorId)}</strong>
              {status && <span className="team-map-status" data-phase={status.key}>
                {status.key === 'done' && <Icon name="check" size={12} />}{status.label}
              </span>}
              {job?.task && <span className="team-map-task">{job.task}</span>}
              {job?.phase === 'working' && job.turnId && <LiveFeed turnId={job.turnId} />}
            </span>;
            return job ? <Button key={actorId} ref={refFor(actorId)} type="button" appearance="plain" className="team-map-node team-map-pick"
              onClick={() => onActivity(job)} aria-description={`Assigned by ${name(job.fromAgentId)}`}>
              {face}{copy}<Icon name="chevron-right" size={13} />
            </Button>
              : <div key={actorId ?? 'you'} ref={refFor(actorId)} className="team-map-node">{face}{copy}</div>;
          })}
        </div>
      </div>
    </aside>
  );
}
