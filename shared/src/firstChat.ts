import { BUILT_IN_TEMPLATES, type AgentTemplate } from './templates.ts';

function starter(templateId: string, overview: string, overrides: Partial<Omit<AgentTemplate, 'id' | 'category'>> = {}) {
  const { id, category, ...agent } = BUILT_IN_TEMPLATES.find((template) => template.id === templateId)!;
  return { agent: { ...agent, ...overrides }, overview };
}

/** The team the Manager suggests on first run (stage 51): opstack's three agents, as standalone copies. */
export const STARTER_AGENTS = [
  starter('design-engineer', 'Designs and builds screens and flows in code.'),
  starter('visual-designer', 'Shapes the visual style and polishes the interface.'),
  starter('qa-reviewer', 'Tests changes and reviews code.'),
] as const;

/** The first-run team before stage 51, by name, with the portrait each had: old welcome messages still show their faces,
 *  and old installs still find these agents as their starters. */
export const LEGACY_STARTER_PORTRAITS: Readonly<Record<string, string>> = {
  'UXUI Designer': 'derek-fung.webp', 'Visual Designer': 'keung-mak.webp', Developer: 'chris-wong.webp', 'QA Reviewer': 'tung-gor.webp',
};

/** The portrait for a name on a first-run team card: today's starter, else one from before stage 51. */
export function starterPortrait(name: string): string | undefined {
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
  return STARTER_AGENTS.find(({ agent }) => key(agent.name) === key(name))?.agent.portrait
    ?? Object.entries(LEGACY_STARTER_PORTRAITS).find(([n]) => key(n) === key(name))?.[1];
}

export const DEFAULT_MANAGER_NAME = 'Oscar';
export const MAX_DISPLAY_NAME = 40;
export const FIRST_CHAT_REPLY_TYPING_MS = 2_000;
export const FIRST_CHAT_NAME_SKIP_REPLY = 'I’ll share my name later. Can you introduce me to the team first?';
export const FIRST_CHAT_TEAM_TITLE = 'Select to add agent(s) to team.';
const LEGACY_TASK_PROMPT = 'I can help you build a website, make slides, brainstorm ideas, or tackle another task. If you already have a project, I can help with that too.';
const PREVIOUS_TASK_QUESTION = 'Next, need help on any task?';
const PREVIOUS_TASK_QUESTION_2 = 'Next, what would you like to begin with?';
const TASK_READY = 'Ready to start working anytime.\n\nJust let me know what task you would like to begin with.';
const TASK_PROMPT_AFTER_ADD = `Great! ${TASK_READY}`;
const TASK_PROMPT_AFTER_SKIP = `Sure, you can decide later.\n\n${TASK_READY}`;

export function firstChatTaskPrompt(addedAgents: boolean): string {
  return addedAgents ? TASK_PROMPT_AFTER_ADD : TASK_PROMPT_AFTER_SKIP;
}

export function isFirstChatTaskPrompt(text: string): boolean {
  return text === TASK_PROMPT_AFTER_ADD || text === TASK_PROMPT_AFTER_SKIP || text === LEGACY_TASK_PROMPT
    || [PREVIOUS_TASK_QUESTION, PREVIOUS_TASK_QUESTION_2].some((q) => text === `Looks good.\n\n${q}` || text === `Sure, you can decide later.\n\n${q}`);
}

const escapeMarkdown = (text: string) => text.replace(/[\\`*_{}\[\]()<>~@#|]/g, '\\$&');

const LEGACY_TEAM_INTRO = 'I’ve set up a team for you, and we’re ready to get to work whenever you are. I can coordinate the team for you.';
const STARTER_TEAM_INTRO = 'Here are 3 agents I’d suggest starting with.';
/** Earlier wordings, so old welcome messages still show their team card. */
const LEGACY_STARTER_TEAM_INTROS = ['Here are 4 agents I’d suggest starting with.', 'Here are four agents I’d suggest starting with.'];

export function firstChatWelcome(managerName: string): string {
  return `Hi, I’m ${escapeMarkdown(managerName)}, the project manager! Very nice to meet you.`;
}

export function firstChatTeamOffer(name?: string): string {
  const greeting = name ? `Nice to meet you, ${escapeMarkdown(name)}! ` : '';
  const team = STARTER_AGENTS.map(({ agent, overview }) => `- **${escapeMarkdown(agent.name)}** · ${overview}`).join('\n');
  return `${greeting}${STARTER_TEAM_INTRO}\n\n${team}\n\n${FIRST_CHAT_TEAM_TITLE}`;
}

export function firstChatTeamReply(count: number): string {
  if (count === 0) return 'I’ll skip for now.';
  return `Add ${count} ${count === 1 ? 'agent' : 'agents'} to my team.`;
}

/** Absent selection is the original confirmation that adds all suggestions. */
export function firstChatStarterSelection(names: unknown): string[] | null {
  const available = STARTER_AGENTS.map(({ agent }) => agent.name);
  if (names === undefined) return available;
  if (!Array.isArray(names) || !names.length || !names.every((name) => available.includes(name))) return null;
  return available.filter((name) => names.includes(name));
}

/** Read the welcome roster from the stored message so existing transcripts can show the same avatars. */
export function firstChatRoster(text: string) {
  const [greeting, markdown, question, extra] = text.split('\n\n');
  const suggested = (question === FIRST_CHAT_TEAM_TITLE || question === 'Want to add them to your team now?' || question === 'Would you like me to add them to your team?')
    && [STARTER_TEAM_INTRO, ...LEGACY_STARTER_TEAM_INTROS].some((intro) => greeting.endsWith(intro));
  const legacy = question === 'What should I call you?' && greeting.endsWith(LEGACY_TEAM_INTRO);
  if ((!suggested && !legacy) || extra !== undefined) return null;
  const agents = markdown.split('\n').map((line) => /^- \*\*(.+)\*\* · (.+)$/.exec(line));
  if (!agents.every((agent) => agent !== null)) return null;
  return { markdown, question, suggested, agents: agents.map((agent) => ({ name: agent[1].replace(/\\(.)/g, '$1'), role: agent[2] })) };
}

/** Words people type as a reply or a request, so a message holding one isn't taken for a name. */
const NOT_NAME_WORDS = new Set(`hi hello hey yo thanks thank help skip yes yeah yep no nope nah ok okay sure cool nice great
  good fine later maybe what why who how when where stop cancel next continue done none nothing sorry add all not now just
  chat chatting start build make create fix new project website app please morning afternoon evening there here ready busy
  back looking trying going tomorrow soon you me it is am are`.split(/\s+/));
const NAME_SHAPE = /^[\p{Lu}][\p{L}\p{M}'’.-]+(?: [\p{Lu}][\p{L}\p{M}'’.-]*){0,2}$/u;
const hasReplyWord = (value: string) => value.toLowerCase().split(/\s+/).some((word) => NOT_NAME_WORDS.has(word.replace(/[.!,?]+$/, '')));
const bareName = (value: string) => value.length <= MAX_DISPLAY_NAME && NAME_SHAPE.test(value) && !hasReplyWord(value) ? value : undefined;

/** Take an explicit introduction or a short standalone name during the name step. "My name is …" is taken as written. */
export function setupNameAnswer(text: string): string | undefined {
  const value = text.trim();
  const stated = /^(?:please\s+)?my name is\s+([^\r\n]+)$/i.exec(value)?.[1]?.trim();
  if (stated) return stated;
  const asked = /^(?:please\s+)?call me\s+([^\r\n]+)$/i.exec(value)?.[1]?.trim().replace(/[.!]$/, '');
  if (asked) return hasReplyWord(asked) ? undefined : asked;
  const introduced = /^(?:i am|i['’]?m)\s+([^\r\n]+)$/i.exec(value)?.[1]?.trim();
  if (introduced) return bareName(introduced.replace(/[.!]$/, ''));
  return bareName(value);
}

const typedAnswer = (text: string) => text.toLowerCase().replace(/[.!]+/g, ' ').replace(/\s+/g, ' ').trim();

/** A typed answer to the team offer that means the same as the card: the agents to add, [] to skip, or undefined for
 *  anything else, which is ordinary chat. Only whole, unambiguous answers count. */
export function setupTeamAnswer(text: string): string[] | undefined {
  const value = typedAnswer(text);
  const plain = value.replace(/,/g, '').replace(/ please$/, '');
  if (/^(?:skip(?: for now)?|i['’]?ll skip(?: for now)?|no(?: thanks| thank you)?|nope|not now|(?:maybe )?later)$/.test(plain)) return [];
  const names = STARTER_AGENTS.map(({ agent }) => agent.name);
  if (/^(?:yes|yeah|yep|sure|(?:(?:yes|yeah|yep|sure|ok|okay) )?(?:please )?(?:add )?(?:all(?: of them)?|them all|all (?:3|three)(?: agents)?)|(?:(?:yes|sure|ok|okay) )?(?:please )?add (?:them|(?:3|three) agents))$/.test(plain)) return names;
  const listed = /^(?:(?:yes|sure|ok|okay),? )?(?:please )?(?:add )?(.+?)(?:,? please)?$/.exec(value)?.[1];
  const picked = listed?.split(/\s*(?:,\s*and\b|,|&|\band\b)\s*/)
    .map((part) => names.find((name) => name.toLowerCase() === part.replace(/^(?:the|a|an) /, '')));
  return picked?.every((name) => name !== undefined) ? names.filter((name) => picked.includes(name)) : undefined;
}

/** Whether a typed message picks "Just chatting" on the last card. */
export function isSetupChatAnswer(text: string): boolean {
  return /^(?:just |keep )?(?:chat|chatting)$/.test(typedAnswer(text));
}
