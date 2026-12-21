/** A demo work channel that agents can play scripted turns in, through the same events the real server sends: live
 *  turns, the team map, the queue, file changes, the task card and Code changes. The newsletter round (teamRound.ts)
 *  and the To-do tasks (todoRound.ts) are played on one. Whoever makes it owns the agents, the channel and the task;
 *  the stage owns the branch. */
import type {
  Agent, BranchChanges, ConversationWithMembers, Message, MessageBlock, MessageKind, ServerEvent, Task, TeamRound, TeamRoundJob,
} from 'shared';
import type { FileChange } from './teamScript.ts';

export type Reply = { status: number; data: unknown; raw?: string };
type Body = Record<string, any>;
const ok = (data: unknown = {}): Reply => ({ status: 200, data });
const no = (status: number, error: string): Reply => ({ status, data: { error } });

/** One thing an agent does in its turn, before its reply. */
export type Step =
  | { plan: string }
  | { done: string }
  | { think: string }
  | { tool: string; input: Record<string, unknown>; result: string; ms?: number; error?: boolean };

export interface TurnScript {
  task?: string;
  steps: Step[];
  reply: string;
  kind?: MessageKind;
  files?: FileChange[];
  /** What the branch shows for files whose change against main isn't this turn's patch (a fix to a file that is new there). */
  onBranch?: FileChange[];
  commit?: string;
  costUsd: number;
}

export interface StageSetup {
  emit: (e: ServerEvent) => void;
  /** 2 plays twice as fast. */
  speed: number;
  id: (prefix: string) => string;
  /** Keeps a message in the demo's history (and moves its conversation's last activity). */
  store: (message: Message) => void;
  channel: ConversationWithMembers;
  task: Task;
  projectPath: string;
  branch: string;
  worktree: string;
  /** The commits' hashes by subject, the same ones the agents' `git commit` output prints. */
  hashes: Record<string, string>;
  manager: Agent;
}

export function createStage({ emit, speed, id, store, channel, task, projectPath, branch, worktree, hashes, manager }: StageSetup) {
  const now = () => new Date().toISOString();
  let halted = false;
  /** Once the stage is stopped this never settles, so what was playing goes no further. */
  const wait = (ms: number) => new Promise<void>((done) => setTimeout(() => { if (!halted) done(); }, ms / speed));
  /** The turns going on now. */
  const live = new Set<string>();

  const say = (sender: Message['sender'], text: string) => {
    const message: Message = {
      id: id('message'), conversationId: channel.id, sender, agentId: null, kind: 'chat', text, blocks: [{ type: 'text', text }],
      costUsd: null, createdAt: now(),
    };
    store(message);
    emit({ type: 'message.created', message });
  };
  const taskChanged = (patch: Partial<Task>) => {
    Object.assign(task, patch, { updatedAt: now() });
    emit({ type: 'task.changed', task });
  };

  // The branch: files changed so far (latest patch per file, kept in order) and its commits.
  const changed = new Map<string, FileChange>();
  const commits: BranchChanges['commits'] = [];
  let merged = false;

  // ---- the team map: one round per request, a job per agent per wave
  let round: TeamRound = { id: 0, conversationId: channel.id, coordinatorId: manager.id, jobs: [] };
  const publish = () => emit({ type: 'team.round', round });
  const patchJob = (jobId: string, patch: Partial<TeamRoundJob>) => {
    round = { ...round, jobs: round.jobs.map((j) => (j.id === jobId ? { ...j, ...patch } : j)) };
    publish();
  };
  let wave = 0;
  /** The waves still waiting, for the "Next: …" strip. */
  let waiting: string[][] = [];
  const schedule = (agentIds: string[], from: string | null) => {
    wave += 1;
    const previous = waiting.at(-1) ?? [];
    const jobs = agentIds.map((agentId): TeamRoundJob => ({
      id: `${wave}:${agentId}`, agentId, fromAgentId: from, waitingFor: previous.filter((x) => x !== agentId), phase: 'queued',
    }));
    round = { ...round, jobs: [...round.jobs, ...jobs] };
    publish();
    waiting = [...waiting, agentIds];
    emit({ type: 'queue.changed', conversationId: channel.id, waves: waiting.slice(1) });
    return jobs.map((j) => j.id);
  };
  const waveStarts = () => {
    emit({ type: 'queue.changed', conversationId: channel.id, waves: waiting.slice(1) });
  };
  const waveEnds = () => {
    waiting = waiting.slice(1);
    emit({ type: 'queue.changed', conversationId: channel.id, waves: waiting.slice(1) });
  };

  /** Plays one agent turn: the live trace, block by block, then the saved reply. */
  const turn = async (who: Agent, jobId: string, t: TurnScript) => {
    const turnId = id('turn');
    const startedAt = now();
    live.add(turnId);
    emit({ type: 'turn.started', turnId, conversationId: channel.id, agentId: who.id, startedAt, ...(t.task && { task: t.task }) });
    patchJob(jobId, { phase: 'working', turnId, handedAt: startedAt, task: t.task });
    const trace: MessageBlock[] = [];
    const block = (b: MessageBlock) => {
      const stamped = { ...b, at: now() } as MessageBlock;
      trace.push(stamped);
      emit({ type: 'turn.block', turnId, block: stamped });
    };
    /** Fake typing: the text streams in a few letters at a time, at a pace you can read along with. */
    const type = async (text: string) => {
      for (let i = 0; i < text.length; i += 4) {
        emit({ type: 'turn.delta', turnId, text: text.slice(i, i + 4) });
        await wait(text[i + 3] === '\n' || text[i + 3] === '.' ? 90 : 30);
      }
    };
    await wait(700);
    for (const step of t.steps) {
      if ('plan' in step) { block({ type: 'update', kind: 'plan', text: step.plan }); await wait(900); }
      else if ('done' in step) { block({ type: 'update', kind: 'done', text: step.done }); await wait(500); }
      else if ('think' in step) { block({ type: 'text', text: step.think }); await wait(300); }
      else {
        const callId = id('tool');
        block({ type: 'tool_use', id: callId, name: step.tool, input: step.input });
        await wait((step.ms ?? 900) * 0.7);
        block({ type: 'tool_result', toolUseId: callId, content: step.result, isError: !!step.error });
        await wait(200);
      }
    }
    await wait(300);
    await type(t.reply);
    block({ type: 'text', text: t.reply });
    if (t.files?.length) {
      for (const f of [...t.files, ...(t.onBranch ?? [])]) changed.set(f.path, f);
      trace.push({ type: 'file_changes', files: t.files.map(({ path, patch }) => ({ path, patch })), truncated: false, omitted: false });
    }
    if (t.commit) {
      commits.unshift({ hash: hashes[t.commit] ?? '0000000000', subject: t.commit, author: who.name, date: now() });
    }
    const message: Message = {
      id: id('message'), conversationId: channel.id, sender: 'agent', agentId: who.id, kind: t.kind ?? 'chat', text: t.reply,
      blocks: t.task ? [{ type: 'assignment', task: t.task }, ...trace] : trace, costUsd: t.costUsd, createdAt: startedAt,
    };
    store(message);
    task.channel = { memberIds: channel.members.map((m) => m.id), costUsd: +((task.channel?.costUsd ?? 0) + t.costUsd).toFixed(3) };
    live.delete(turnId);
    emit({ type: 'turn.done', turnId, message });
    patchJob(jobId, { phase: 'done', returnedAt: now(), messageId: message.id });
  };

  /** Adds the team to the channel, as Oscar's routing does. Anyone already in it is left as they are. */
  const join = (who: Agent[]) => {
    const fresh = who.filter((a) => !channel.members.some((m) => m.id === a.id));
    if (!fresh.length) return;
    channel.members = [...channel.members, ...fresh];
    emit({ type: 'conversation.changed', conversation: channel });
    const names = fresh.map((a) => `@${a.name}`);
    say('system', `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ` : ''}${names.at(-1)} joined the channel, invited by ${manager.name}.`);
  };

  /** A new request: the team map starts empty. */
  const begin = () => {
    round = { id: round.id + 1, conversationId: channel.id, coordinatorId: manager.id, jobs: [] };
    publish();
  };

  const changes = (): BranchChanges => {
    const files = [...changed.values()];
    return {
      base: 'main', branch, repoPath: projectPath, worktreePath: merged ? null : worktree,
      commits: merged ? [] : commits, files: merged ? [] : files.map(({ path, added, removed }) => ({ path, added, removed })),
      patch: merged ? '' : files.map((f) => f.patch).join(''), truncated: false, uncommitted: [],
      ahead: merged ? 0 : commits.length, behind: 0, merged, canPr: true,
    };
  };

  const fileContent = (path: string) => {
    const rel = path.startsWith(`${worktree}/`) ? path.slice(worktree.length + 1) : path.startsWith(`${projectPath}/`) ? path.slice(projectPath.length + 1) : path;
    return changed.get(rel)?.content ?? null;
  };

  /** The requests about the round's channel, branch and files. Anything else is the demo's: undefined. */
  const handle = (method: string, url: URL, body: Body): Reply | undefined => {
    const path = url.pathname.replace(/^\/api\//, '');
    const [root, key, sub] = path.split('/');
    if (method === 'GET' && path === 'local-file') {
      const text = fileContent(url.searchParams.get('path') ?? '');
      return text === null ? undefined : { status: 200, data: null, raw: text };
    }
    if (root === 'tasks' && key === task.id && !sub && method === 'PUT') { taskChanged(body as Partial<Task>); return ok(task); }
    if (root !== 'conversations' || key !== channel.id) return undefined;
    if (sub === 'files' && method === 'POST') {
      return ok((body.paths as string[]).map((p) => {
        const text = fileContent(p);
        return { path: p, exists: text !== null, size: text?.length ?? null, modifiedAt: text !== null ? now() : null };
      }));
    }
    if (sub === 'target') return ok({ cwd: merged ? projectPath : worktree, mode: 'worktree', workspaceId: task.workspaceId, branch: merged ? null : branch, warning: null });
    if (sub === 'branch-state') return ok({ git: true, branch: channel.branch, merged, worktree: merged ? null : worktree, dirty: false });
    if (sub === 'changes') return ok(changes());
    if (sub === 'merge') {
      merged = true;
      if (body.moveToDone) taskChanged({ status: 'done' });
      return ok({ commit: 'a7d2e90f1b', task, worktreeError: null });
    }
    if (sub === 'pr') return no(400, 'The demo has no GitHub remote. In the real app this opens a pull request.');
    if (sub === 'stop') return ok();
    return undefined;
  };

  /** Ends everything at once, as Stop does. The stage can't be played again. */
  const stop = () => {
    halted = true;
    for (const turnId of live) emit({ type: 'turn.silent', turnId, conversationId: channel.id });
    live.clear();
    waiting = [];
    emit({ type: 'queue.changed', conversationId: channel.id, waves: [] });
    round = { ...round, jobs: round.jobs.map((j) => (j.phase === 'working' || j.phase === 'queued' ? { ...j, phase: 'stopped' } : j)) };
    publish();
  };

  return {
    stop,
    /** The branch's folder, while it has one. */
    worktree: () => (merged ? [] : [{ path: worktree, branch }]),
    wait, say, taskChanged, begin, schedule, waveStarts, waveEnds, turn, join, handle,
    /** A file's path in the branch's folder. */
    wt: (path: string) => `${worktree}/${path}`,
    /** The waves waiting behind the running one, for GET /queues. */
    queue: () => waiting.slice(1),
  };
}
