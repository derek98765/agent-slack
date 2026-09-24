import { userInfo } from 'node:os';
import type { Agent, ConversationWithMembers, Message } from 'shared';
import type { Db } from './db.ts';
import type { TurnCoordinator } from './turns.ts';

/** Finds @Name / @slug mentions (case-insensitive). Longest member name wins at each '@'. Ordered, de-duplicated. */
export function parseMentions(text: string, members: Agent[]): Agent[] {
  const out: Agent[] = [];
  const sorted = [...members].sort((x, y) => y.name.length - x.name.length);
  const re = /(^|[^\w.])@/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const rest = text.slice(m.index + m[0].length);
    const hit = sorted.find((a) =>
      [a.name, a.slug].some((key) => rest.toLowerCase().startsWith(key.toLowerCase()) && !/[\w-]/.test(rest.charAt(key.length))),
    );
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

/** The messages an agent hasn't seen yet, as "[Name]: text" lines. Its own replies and system notes are skipped. */
export function buildCatchUp(
  messages: Message[], agent: Agent, members: Agent[], lastSeenId: string | null,
  userName: string, includeHeader: boolean, title: string,
): { bundle: string; upTo: string | null } {
  const start = lastSeenId ? messages.findIndex((m) => m.id === lastSeenId) + 1 : 0;
  const fresh = messages.slice(start);
  const names = new Map(members.map((a) => [a.id, a.name]));
  const lines = fresh
    .filter((m) => m.sender !== 'system' && !(m.sender === 'agent' && m.agentId === agent.id))
    .map((m) => `[${m.sender === 'user' ? userName : names.get(m.agentId ?? '') ?? 'Agent'}]: ${m.text}`);
  if (!lines.length) return { bundle: '', upTo: fresh.at(-1)?.id ?? lastSeenId };
  const header = includeHeader
    ? `(You are in the group chat #${title} with ${[userName, ...members.map((a) => a.name).sort()].join(', ')}. New messages since you last looked:)\n`
    : '';
  return { bundle: header + lines.join('\n'), upTo: fresh.at(-1)!.id };
}

/** Routes user messages: direct chats get one turn; group chats queue the @mentioned agents one after another. */
export class Orchestrator {
  private queues = new Map<string, Promise<void>>();
  private pending = new Map<string, number>();
  private readonly userName: string;

  constructor(private readonly deps: { db: Db; turns: TurnCoordinator; userName?: string }) {
    this.userName = deps.userName ?? process.env.USER_NAME ?? userInfo().username;
  }

  handleUserMessage(conv: ConversationWithMembers, message: Message): void {
    if (conv.kind === 'direct') {
      const agent = conv.members[0];
      if (agent) this.enqueue(conv.id, async () => { await this.deps.turns.startTurn(conv.id, agent.id, message.text).done; });
      return;
    }
    for (const agent of parseMentions(message.text, conv.members)) this.enqueue(conv.id, () => this.runCatchUp(conv.id, agent.id));
  }

  /** True while the conversation has queued or running work. */
  isActive(conversationId: string): boolean {
    return (this.pending.get(conversationId) ?? 0) > 0;
  }

  /** Resolves once everything queued for the conversation has finished. */
  whenIdle(conversationId: string): Promise<void> {
    return this.queues.get(conversationId) ?? Promise.resolve();
  }

  private enqueue(conversationId: string, job: () => Promise<void>): void {
    this.pending.set(conversationId, (this.pending.get(conversationId) ?? 0) + 1);
    const prev = this.queues.get(conversationId) ?? Promise.resolve();
    const next = prev.then(job).catch(() => undefined).finally(() => {
      this.pending.set(conversationId, (this.pending.get(conversationId) ?? 1) - 1);
    });
    this.queues.set(conversationId, next);
  }

  private async runCatchUp(conversationId: string, agentId: string): Promise<void> {
    const { db, turns } = this.deps;
    const conv = db.getConversation(conversationId);
    const agent = conv?.members.find((a) => a.id === agentId);
    if (!conv || !agent) return;
    const session = db.getSession(conversationId, agentId);
    const { bundle, upTo } = buildCatchUp(
      db.listMessages(conversationId), agent, conv.members, session?.lastSeenMessageId ?? null,
      this.userName, !session?.claudeSessionId, conv.title,
    );
    if (!bundle) return;
    await turns.startTurn(conversationId, agentId, bundle).done;
    db.upsertSession({ conversationId, agentId, lastSeenMessageId: upTo });
  }
}
