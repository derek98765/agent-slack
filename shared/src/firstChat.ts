import { BUILT_IN_TEMPLATES, type AgentTemplate } from './templates.ts';

function starter(templateId: string, overview: string, overrides: Partial<Omit<AgentTemplate, 'id' | 'category'>> = {}) {
  const { id, category, ...agent } = BUILT_IN_TEMPLATES.find((template) => template.id === templateId)!;
  return { agent: { ...agent, templateId: id, ...overrides }, overview };
}

/** The team the Manager suggests on first run (stage 51): opstack's three agents, as standalone copies. */
export const STARTER_AGENTS = [
  starter('design-engineer', 'Designs and builds screens and flows in code.'),
  starter('visual-designer', 'Shapes the visual style and polishes the interface.'),
  starter('bug-fixer', 'Fixes bugs and small, clear tasks.'),
  starter('qa-reviewer', 'Tests changes and reviews code.'),
  starter('ppt-designer', 'Turns your ideas into clear HTML slide decks.'),
  starter('2d-artist', 'Makes illustrations, icons and images.'),
  starter('video-animator', 'Makes motion graphics and short videos.'),
] as const;

export type WorkChoice = 'build' | 'slides' | 'media' | 'later';

export const WORK_OPTIONS: readonly { id: WorkChoice; label: string }[] = [
  { id: 'build', label: 'Build websites or apps' },
  { id: 'slides', label: 'Make presentation slides' },
  { id: 'media', label: 'Generate images and videos' },
  { id: 'later', label: 'I’ll decide later' },
];

const WORK_TEAMS: Record<Exclude<WorkChoice, 'later'>, string[]> = {
  build: ['Design Engineer', 'Visual Designer', 'Bug Fixer', 'QA Reviewer'],
  slides: ['Ppt Designer', '2D Artist'],
  media: ['2D Artist', 'Video Animator'],
};

/** The agents the picked work options imply: options' order, each agent once. [] for "decide later". */
export function workTeam(choices: WorkChoice[]): string[] {
  const names: string[] = [];
  for (const { id } of WORK_OPTIONS) {
    if (id === 'later' || !choices.includes(id)) continue;
    for (const name of WORK_TEAMS[id]) if (!names.includes(name)) names.push(name);
  }
  return names;
}

const joinNames = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** What the user says when they pick work options: "I build websites or apps and make presentation slides." */
export function firstChatWorkReply(choices: WorkChoice[]): string {
  const picked = WORK_OPTIONS.filter(({ id }) => id !== 'later' && choices.includes(id))
    .map(({ label }) => label.charAt(0).toLowerCase() + label.slice(1));
  return picked.length ? `I ${joinNames(picked)}.` : 'I’ll decide later.';
}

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
export const FIRST_CHAT_NAME_SKIP_REPLY = 'I’ll share my name later.';
export const FIRST_CHAT_TEAM_TITLE = 'Select to add agent(s) to team.';
export const FIRST_CHAT_WORK_TITLE = 'What do you mostly work on?';
/** Earlier task-question wordings, so old transcripts show them as plain text. */
const LEGACY_TASK_PROMPT = 'I can help you build a website, make slides, brainstorm ideas, or tackle another task. If you already have a project, I can help with that too.';
const PREVIOUS_TASK_QUESTION = 'Next, need help on any task?';
const PREVIOUS_TASK_QUESTION_2 = 'Next, what would you like to begin with?';
const TASK_READY = 'Ready to start working anytime.\n\nJust let me know what task you would like to begin with.';
const TASK_PROMPT_AFTER_ADD = `Great! ${TASK_READY}`;
const TASK_PROMPT_AFTER_SKIP = `Sure, you can decide later.\n\n${TASK_READY}`;

/** Still used by the demo until it drops the task step. */
export function firstChatTaskPrompt(addedAgents: boolean): string {
  return addedAgents ? TASK_PROMPT_AFTER_ADD : TASK_PROMPT_AFTER_SKIP;
}

export function isFirstChatTaskPrompt(text: string): boolean {
  return text === TASK_PROMPT_AFTER_ADD || text === TASK_PROMPT_AFTER_SKIP || text === LEGACY_TASK_PROMPT
    || [PREVIOUS_TASK_QUESTION, PREVIOUS_TASK_QUESTION_2].some((q) => text === `Looks good.\n\n${q}` || text === `Sure, you can decide later.\n\n${q}`);
}

const escapeMarkdown = (text: string) => text.replace(/[\\`*_{}\[\]()<>~@#|]/g, '\\$&');

const LEGACY_TEAM_INTRO = 'I’ve set up a team for you, and we’re ready to get to work whenever you are. I can coordinate the team for you.';
const STARTER_TEAM_INTRO = 'Here are the agents I’d suggest for your work.';
/** Earlier wordings, so old welcome messages still show their team card. */
const LEGACY_STARTER_TEAM_INTROS = ['Here are 3 agents I’d suggest starting with.', 'Here are 4 agents I’d suggest starting with.', 'Here are four agents I’d suggest starting with.'];

export function firstChatWelcome(managerName: string): string {
  return `Hi, I’m ${escapeMarkdown(managerName)}, the project manager! Very nice to meet you.`;
}

export function firstChatWorkPrompt(name?: string): string {
  return `${name ? `Nice to meet you, ${escapeMarkdown(name)}!` : 'No problem.'} ${FIRST_CHAT_WORK_TITLE}`;
}

export function isFirstChatWorkPrompt(text: string): boolean {
  return /^(?:Nice to meet you, [^\n]+!|No problem\.) What do you mostly work on\?$/.test(text);
}

export function firstChatTeamOffer(names: string[]): string {
  const team = names.map((name) => STARTER_AGENTS.find(({ agent }) => agent.name === name))
    .filter((entry) => entry !== undefined)
    .map(({ agent, overview }) => `- **${escapeMarkdown(agent.name)}** · ${overview}`).join('\n');
  return `${STARTER_TEAM_INTRO}\n\n${team}\n\n${FIRST_CHAT_TEAM_TITLE}`;
}

/** Oscar's last scripted message. leftOut names agents that need a provider that isn't connected. */
/** The Manager's last words in the guided chat, as two messages sent one after the other. */
export function firstChatClosing(added: boolean, leftOut: string[]): [string, string] {
  const first = added ? 'Great, we’re ready to start whenever you are.' : 'No problem, you can add agents anytime.';
  const next = added
    ? 'Tell me what you’d like to get done and I’ll bring in the right person, or message any agent directly in the sidebar.'
    : 'Tell me what you’d like to get done and I’ll bring in the right person.';
  return [first, leftOut.length ? `${next} ${joinNames(leftOut)} ${leftOut.length === 1 ? 'needs' : 'need'} Codex: connect it and add them from the templates.` : next];
}

export function firstChatTeamReply(count: number): string {
  if (count === 0) return 'I’ll skip for now.';
  return `Add ${count} ${count === 1 ? 'agent' : 'agents'} to my team.`;
}

/** Absent selection is the original confirmation that adds every offered agent. Only names the offer showed are valid. */
export function firstChatStarterSelection(names: unknown, offered?: string[]): string[] | null {
  const available = offered ?? STARTER_AGENTS.map(({ agent }) => agent.name);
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
export function setupTeamAnswer(text: string, offered: string[]): string[] | undefined {
  const value = typedAnswer(text);
  const plain = value.replace(/,/g, '').replace(/ please$/, '');
  if (/^(?:skip(?: for now)?|i['’]?ll skip(?: for now)?|no(?: thanks| thank you)?|nope|not now|(?:maybe )?later)$/.test(plain)) return [];
  if (/^(?:yes|yeah|yep|sure|(?:(?:yes|yeah|yep|sure|ok|okay) )?(?:please )?(?:add )?(?:all(?: of them)?|them all|all (?:\d+|two|three|four|five|six|seven)(?: agents)?)|(?:(?:yes|sure|ok|okay) )?(?:please )?add (?:them|(?:\d+|two|three|four|five|six|seven) agents))$/.test(plain)) return offered;
  const listed = /^(?:(?:yes|sure|ok|okay),? )?(?:please )?(?:add )?(.+?)(?:,? please)?$/.exec(value)?.[1];
  const picked = listed?.split(/\s*(?:,\s*and\b|,|&|\band\b)\s*/)
    .map((part) => offered.find((name) => name.toLowerCase() === part.replace(/^(?:the|a|an) /, '')));
  return picked?.every((name) => name !== undefined) ? offered.filter((name) => picked.includes(name)) : undefined;
}

const WORK_WORDS = new Map<string, WorkChoice>([
  ['websites', 'build'], ['website', 'build'], ['apps', 'build'], ['app', 'build'], ['build', 'build'],
  ['slides', 'slides'], ['slide', 'slides'], ['presentations', 'slides'], ['presentation', 'slides'],
  ['images', 'media'], ['image', 'media'], ['videos', 'media'], ['video', 'media'],
]);

/** A typed answer to the work question: whole answers only, anything else (undefined) is ordinary chat. */
export function setupWorkAnswer(text: string): WorkChoice[] | undefined {
  const value = typedAnswer(text).replace(/’/g, "'");
  if (/^(?:later|skip|not sure|i['’]?ll decide later)$/.test(value)) return ['later'];
  if (value === 'all') return ['build', 'slides', 'media'];
  const picked = value.split(/\s*(?:,\s*and\b|,|&|\band\b)\s*/).map((part) => WORK_WORDS.get(part));
  if (!picked.length || picked.some((choice) => choice === undefined)) return undefined;
  return WORK_OPTIONS.map(({ id }) => id).filter((id) => picked.includes(id));
}

/** Whether a typed message picks "Just chatting" on the last card. Still used by the demo until it drops the task step. */
export function isSetupChatAnswer(text: string): boolean {
  return /^(?:just |keep )?(?:chat|chatting)$/.test(typedAnswer(text));
}
