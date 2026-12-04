import { ENGINES, type Agent, type ConversationWithMembers, type EngineSettings } from 'shared';
import type { ChoiceOptions } from './dialog.tsx';

type Chat = Pick<ConversationWithMembers, 'id' | 'title' | 'kind'>;

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
/** "its direct chat, #launch and #docs", the direct chat first. */
export const chatNames = (chats: Chat[]): string =>
  list([...chats].sort((a, b) => Number(a.kind === 'group') - Number(b.kind === 'group')).map((c) => (c.kind === 'group' ? `#${c.title}` : 'its direct chat')));

/** What the agent moves to, in a sentence: "Codex", or "the new Mind" from one Mind to another. */
export const targetName = (agent: Pick<Agent, 'engine'>, to: Pick<EngineSettings, 'engine'>): string =>
  (agent.engine === to.engine ? 'the new Mind' : ENGINES[to.engine].short);

/** The question when an agent is switched to another engine while it is replying. Resolves to 'done' or 'now' (SwitchWhen). */
export function switchQuestion(agent: Pick<Agent, 'name' | 'engine'>, to: Pick<EngineSettings, 'engine'>, chats: Chat[]): ChoiceOptions {
  const next = targetName(agent, to);
  const many = chats.length > 1;
  const where = many || chats[0]?.kind === 'group' ? `It is replying in ${chatNames(chats)}. ` : '';
  // A Mind has nothing to hand over: all it did is in the chat.
  const after = ENGINES[agent.engine].localFiles
    ? `${ENGINES[agent.engine].short} will write a short summary${many ? ' for each chat' : ''} so ${next} can continue.`
    : `${next[0].toUpperCase()}${next.slice(1)} starts from the chat history.`;
  return {
    title: `${agent.name} is still replying`,
    body: `${where}Switching now stops ${many ? 'these replies' : 'this reply'}. ${after}\n\nUntil the switch, new messages wait for ${next}. Your other changes are saved right away.`,
    choices: [{ value: 'done', label: 'Switch when done' }, { value: 'now', label: 'Switch now' }],
  };
}

/** Where a waiting switch stands. `here`: the chat it is shown in, if any; `replying`: the chats it still waits for. */
export function switchStatus(agent: Pick<Agent, 'name' | 'engine'> & Required<Pick<Agent, 'switching'>>, replying: Chat[], here?: string): string {
  const next = targetName(agent, agent.switching.to);
  if (agent.switching.phase === 'summary') return `${ENGINES[agent.engine].short} is writing a summary for ${next}. New messages to ${agent.name} wait for ${next}.`;
  const onlyHere = replying.length === 1 && replying[0].id === here;
  return `${agent.name} switches to ${next} when ${onlyHere ? 'this reply is done' : `it finishes replying${replying.length ? ` in ${chatNames(replying)}` : ''}`}. New messages to it wait for ${next}.`;
}
