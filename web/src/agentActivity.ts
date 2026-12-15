import { type Approval, type LiveTurn, type Message, type MessageBlock, type ServerEvent, type TeamRoundJob } from 'shared';
import { plainText } from './format.ts';

type ActivityPhase = 'live' | 'done' | 'stopped' | 'failed' | 'unavailable' | 'queued' | 'skipped';

export interface ActivityTrace {
  id: string;
  conversationId: string;
  agentId: string;
  phase: ActivityPhase;
  startedAt?: string;
  endedAt?: string;
  task?: string;
  blocks: MessageBlock[];
  liveText?: string;
  error?: string;
}

type ToolUse = Extract<MessageBlock, { type: 'tool_use' }>;

export function firstActivityLine(blocks: MessageBlock[]): string | undefined {
  for (const block of blocks) {
    if (block.type === 'tool_use' || block.type === 'tool_result') break;
    if (block.type !== 'text' && !(block.type === 'update' && block.kind === 'plan')) continue;
    const line = block.text.split('\n').map(plainText).find(Boolean);
    if (line) return line;
  }
  return undefined;
}

export function hasWorkTrace(blocks: MessageBlock[]): boolean {
  return blocks.some((block) => block.type === 'file_changes' || block.type === 'assignment' || block.type === 'update' || block.type === 'tool_use' || block.type === 'plan' || block.type === 'question');
}

function latestRunningTool(blocks: MessageBlock[]): ToolUse | undefined {
  const complete = new Set(blocks.flatMap((block) => block.type === 'tool_result' ? [block.toolUseId] : []));
  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i];
    if (block.type === 'tool_use' && !complete.has(block.id)) return block;
  }
  return undefined;
}

function toolLabel(tool: ToolUse): string {
  const args = tool.input && typeof tool.input === 'object' ? tool.input as Record<string, unknown> : {};
  const path = args.file_path ?? args.path;
  const file = typeof path === 'string' && path ? path.split('/').filter(Boolean).at(-1) : undefined;
  switch (tool.name) {
    case 'Bash': return 'Running a command';
    case 'Read': return file ? `Reading ${file}` : 'Reading files';
    case 'Write': return file ? `Writing ${file}` : 'Writing a file';
    case 'Edit':
    case 'MultiEdit': return file ? `Editing ${file}` : 'Editing files';
    case 'Grep':
    case 'Glob':
    case 'LS': return 'Looking through files';
    case 'WebSearch':
    case 'WebFetch': return 'Looking something up';
    case 'TodoWrite': return 'Updating the plan';
    case 'Task': return 'Delegating work';
    default: return 'Using a tool';
  }
}

export interface FeedLine { key: string; kind: 'plan' | 'done' | 'note' | 'tool'; text: string; state?: 'running' | 'ok' | 'error' }

/** A live turn as short lines for its Team view card, oldest first: the plan, steps done, notes and tool calls. */
export function activityFeed(blocks: MessageBlock[]): FeedLine[] {
  const results = new Map(blocks.flatMap((block) => block.type === 'tool_result' ? [[block.toolUseId, block] as const] : []));
  return blocks.flatMap((block, i): FeedLine[] => {
    if (block.type === 'update') {
      const text = block.text.split('\n').map(plainText).filter(Boolean).join(' · ');
      return text ? [{ key: `${i}`, kind: block.kind === 'done' ? 'done' : 'plan', text }] : [];
    }
    if (block.type === 'text') {
      const text = plainText(block.text);
      return text ? [{ key: `${i}`, kind: 'note', text }] : [];
    }
    if (block.type !== 'tool_use') return [];
    const result = results.get(block.id);
    const args = block.input && typeof block.input === 'object' ? block.input as Record<string, unknown> : {};
    const text = block.name === 'Bash' && typeof args.description === 'string' && args.description ? args.description : toolLabel(block);
    return [{ key: `${i}`, kind: 'tool', text, state: !result ? 'running' : result.isError ? 'error' : 'ok' }];
  });
}

export function liveAgentStatus(turn: LiveTurn, approvals: Approval[], waiting: 'question' | 'plan' | undefined, routing: boolean) {
  const tool = latestRunningTool(turn.blocks);
  if (waiting === 'question' || tool?.name === 'AskUserQuestion') return { waiting: true, label: 'Waiting for your answer' };
  if (waiting === 'plan' || tool?.name === 'ExitPlanMode') return { waiting: true, label: 'Waiting for plan approval' };
  if (approvals.some(({ agentId }) => agentId === turn.agentId)) return { waiting: true, label: 'Waiting for approval' };
  const last = turn.blocks.at(-1);
  return {
    waiting: false,
    label: tool ? toolLabel(tool) : turn.liveText.trim() || last?.type === 'text' ? 'Writing a reply'
      : routing ? 'Coordinating the team' : last ? 'Working' : 'Getting started',
  };
}

export function traceForTurn(turn: LiveTurn): ActivityTrace {
  return {
    ...turn,
    id: turn.turnId,
    phase: 'live',
    task: turn.task ?? firstActivityLine(turn.blocks),
  };
}

export function traceForReply(message: Message, at: string | undefined, previous?: ActivityTrace): ActivityTrace {
  return {
    id: previous?.id ?? message.id,
    conversationId: message.conversationId,
    agentId: message.agentId ?? '',
    phase: 'done',
    startedAt: message.createdAt,
    endedAt: at ?? message.blocks.filter((block) => block.at).at(-1)?.at,
    task: previous?.task ?? message.blocks.find((block) => block.type === 'assignment')?.task ?? firstActivityLine(message.blocks),
    blocks: message.blocks,
  };
}

/** A node in a team round may be opened before it starts or after the live trace has been saved. */
export function traceForTeamJob(job: TeamRoundJob, conversationId: string, live: LiveTurn | undefined, reply: Message | undefined, previous?: ActivityTrace): ActivityTrace {
  const recorded = reply ? traceForReply(reply, job.returnedAt, previous) : live ? traceForTurn(live) : previous;
  const phase = job.phase === 'working' ? recorded?.phase ?? 'unavailable' : job.phase;
  return {
    ...recorded,
    id: job.turnId ?? job.id,
    agentId: job.agentId,
    conversationId,
    phase,
    task: job.task ?? recorded?.task,
    startedAt: job.handedAt ?? recorded?.startedAt,
    endedAt: job.returnedAt ?? recorded?.endedAt,
    blocks: recorded?.blocks ?? [],
  };
}

/** Updates the selected panel with the latest trace, including the last blocks when an active turn ends silently. */
export function updateActivityTrace(trace: ActivityTrace, event: ServerEvent, live: Record<string, LiveTurn>, at: string): ActivityTrace {
  if (event.type === 'turn.error' && event.turnId === trace.id) {
    return { ...trace, phase: event.error === 'stopped' ? 'stopped' : 'failed', error: event.error, endedAt: at };
  }
  if (trace.phase === 'live' || trace.phase === 'unavailable') {
    if (event.type === 'turn.snapshot') {
      const current = live[trace.id];
      return current ? traceForTurn(current) : { ...trace, phase: 'unavailable', endedAt: at };
    }
    if (!('turnId' in event) || event.turnId !== trace.id) return trace;
    if (event.type === 'turn.done') return traceForReply(event.message, at, trace);
    if (event.type === 'turn.silent') return { ...trace, phase: 'done', endedAt: at };
    const current = live[trace.id];
    if (current) return traceForTurn(current);
  }
  return trace;
}
