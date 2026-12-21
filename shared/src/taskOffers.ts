// Tasks an agent suggests in a chat (stage 52): the "Start as task" card and, once the task has run, its result.
import type { PreviewBlock } from './previews.ts';

/** open: waiting for the user. started: it runs in its own work channel. here: the agent does it in this chat.
 *  todo: it is an item in the project's TODO.md (stage 53). replaced: the agent suggested the same task again, so only
 *  the newer card can be started. chatting: the user wants to keep talking about it before choosing. */
export type TaskOfferStatus = 'open' | 'started' | 'here' | 'todo' | 'replaced' | 'chatting';

/** Someone a card would add to the team once the user agrees: a new agent made from a template or, with `agentId`, the
 *  agent they already have from it, given back the `skills` (folders) it lost. `name`: as the card shows it. */
export interface TeamAddition { templateId: string; name: string; agentId?: string; skills?: string[] }

/** One way to staff a suggested task: a label, the agents who would work on it, and why. `adds`: who starting it adds to
 *  the team. `skills`: what each agent could do when it was suggested, by id, checked again on Start. No agents and
 *  nothing to add: the Manager picks from the team in the new channel. */
export interface TaskOption { label: string; agentIds: string[]; reason?: string; adds?: TeamAddition[]; skills?: Record<string, string[]> }

/** On the agent's reply that suggests a task (a TASK block in its text). */
export interface TaskOfferBlock {
  type: 'task_offer';
  title: string;
  /** What the task's channel is told, in markdown. It stands alone: that channel hasn't read this chat. */
  brief: string;
  status: TaskOfferStatus;
  /** In a work channel: the user's message it answers, which isn't part of that channel's work unless it is queued here. */
  sourceMessageId?: string;
  /** ISO, once it is no longer open. */
  decidedAt?: string;
  /** Once started: the work channel and its name then. */
  conversationId?: string;
  channel?: string;
  /** Once added to a TODO: the project it belongs to. */
  workspaceId?: string;
  /** Staffing choices the agent offered, at most three. */
  options?: TaskOption[];
  /** Where the agents recommend doing it. */
  pick?: 'here' | 'channel';
  /** Once started: the index of the option the user chose. */
  chosen?: number;
}

/** done: the agents finished. failed: the run ended in an error. stopped: the user, or a limit, stopped it. */
export type TaskOutcome = 'done' | 'failed' | 'stopped';

/** On the app's message in the chat a task was started from, once its run is over. */
export interface TaskReportBlock {
  type: 'task_report';
  conversationId: string;
  channel: string;
  title: string;
  outcome: TaskOutcome;
  /** The agents' own summary, shortened, or why it ended. Markdown. */
  result: string;
  /** What the user can open in the browser (stage 58), when the work had something to see. */
  preview?: PreviewBlock;
}

/** Where a started task's code stands, for its result card (GET /api/conversations/:id/task-result). `none`: the project
 *  has no git. `empty`: nothing committed. `changes`: commits to review and merge. `merged`: all of it is in the base. */
export interface TaskResultState {
  code: 'none' | 'empty' | 'changes' | 'merged';
  /** Files changed in the channel's folder but not committed, so a merge would miss them. */
  uncommitted: boolean;
}

export const taskOfferOf = (m: { blocks: ReadonlyArray<{ type: string }> }): TaskOfferBlock | null =>
  (m.blocks.find((b) => b.type === 'task_offer') as TaskOfferBlock | undefined) ?? null;

export const taskReportOf = (m: { blocks: ReadonlyArray<{ type: string }> }): TaskReportBlock | null =>
  (m.blocks.find((b) => b.type === 'task_report') as TaskReportBlock | undefined) ?? null;

/** What became of the suggestion, as the agents and search read it. */
function offerOutcome(b: TaskOfferBlock): string {
  if (b.status === 'started') return `The user started it as its own task${b.channel ? ` in #${b.channel}` : ''}.`;
  if (b.status === 'here') return 'The user asked for it to be done in this chat.';
  if (b.status === 'todo') return "The user added it to the project's TODO.md, to be built later.";
  if (b.status === 'chatting') return 'The user wanted to keep talking about it before choosing.';
  if (b.status === 'replaced') return 'Replaced by a newer suggestion.';
  return b.sourceMessageId ? 'Not started, and not part of the work here unless the user says so.' : '';
}

/** A suggestion's message text: what the agent wrote around it, the task, then what the user did with it. */
export const taskOfferText = (prose: string, b: TaskOfferBlock): string =>
  [prose.trim(), `Suggested task: ${b.title}\n${b.brief.trim()}`, offerOutcome(b)].filter(Boolean).join('\n\n');

export const TASK_OUTCOME_LABEL: Record<TaskOutcome, string> = { done: 'Done', failed: 'Failed', stopped: 'Stopped' };

const REPORT_VERB: Record<TaskOutcome, string> = { done: 'is done', failed: 'failed', stopped: 'was stopped' };

/** The result's message text, with a link to the channel. */
export const taskReportText = (b: TaskReportBlock): string =>
  `${b.title} ${REPORT_VERB[b.outcome]} in [#${b.channel}](#/c/${b.conversationId}).\n\n${b.result}`.trim();
