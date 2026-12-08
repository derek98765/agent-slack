import { BUILT_IN_TEMPLATES, type AgentTemplate } from './templates.ts';

function starter(templateId: string, overview: string, overrides: Partial<Omit<AgentTemplate, 'id' | 'category'>> = {}) {
  const { id, category, ...agent } = BUILT_IN_TEMPLATES.find((template) => template.id === templateId)!;
  return { agent: { ...agent, ...overrides }, overview };
}

export const STARTER_AGENTS = [
  starter('ux-ui-designer', 'Designs user flows, screens, and mockups.', {
    name: 'UXUI Designer',
    portrait: 'derek-fung.webp',
  }),
  starter('creative-designer', 'Shapes the visual style and polishes the interface.', {
    name: 'Visual Designer',
    portrait: 'keung-mak.webp',
    description: 'Sets visual direction and polishes the interface within the project’s design system.',
    persona: `You are a visual designer. Set the visual direction and refine typography, color, layout, and imagery.
- Use the project’s design system and check that the result is legible and accessible.
- Work with the UXUI Designer on the interface and hand off clear styling and asset guidance to the Developer.`,
  }),
  starter('developer', 'Builds features and fixes bugs.', { portrait: 'chris-wong.webp' }),
  starter('qa-reviewer', 'Tests changes and reviews code.', { portrait: 'tung-gor.webp' }),
] as const;

export const DEFAULT_MANAGER_NAME = 'Oscar';
export const MAX_DISPLAY_NAME = 40;
export const FIRST_CHAT_TASK_PROMPT = 'I can help you build a website, make slides, brainstorm ideas, or tackle another task. If you already have a project, I can help with that too.';

const escapeMarkdown = (text: string) => text.replace(/[\\`*_{}\[\]()<>~@#|]/g, '\\$&');

const LEGACY_TEAM_INTRO = 'I’ve set up a team for you, and we’re ready to get to work whenever you are. I can coordinate the team for you.';
export const FIRST_CHAT_TEAM_QUESTION = 'Want to add them to your team now?';

export function firstChatWelcome(managerName: string): string {
  return `Hi, I’m ${escapeMarkdown(managerName)}, the project manager! Very nice to meet you.`;
}

export function firstChatTeamOffer(name?: string): string {
  const greeting = name ? `Nice to meet you, ${escapeMarkdown(name)}! ` : '';
  const team = STARTER_AGENTS.map(({ agent, overview }) => `- **${escapeMarkdown(agent.name)}** · ${overview}`).join('\n');
  return `${greeting}Here are four agents I’d suggest starting with.\n\n${team}\n\n${FIRST_CHAT_TEAM_QUESTION}`;
}

/** Read the welcome roster from the stored message so existing transcripts can show the same avatars. */
export function firstChatRoster(text: string) {
  const [greeting, markdown, question, extra] = text.split('\n\n');
  const suggested = (question === FIRST_CHAT_TEAM_QUESTION || question === 'Would you like me to add them to your team?')
    && greeting.endsWith('Here are four agents I’d suggest starting with.');
  const legacy = question === 'What should I call you?' && greeting.endsWith(LEGACY_TEAM_INTRO);
  if ((!suggested && !legacy) || extra !== undefined) return null;
  const agents = markdown.split('\n').map((line) => /^- \*\*(.+)\*\* · (.+)$/.exec(line));
  if (!agents.every((agent) => agent !== null)) return null;
  return { markdown, question, suggested, agents: agents.map((agent) => ({ name: agent[1].replace(/\\(.)/g, '$1'), role: agent[2] })) };
}

/** Take an explicit introduction or a short standalone name during the name step. */
export function setupNameAnswer(text: string): string | undefined {
  const value = text.trim();
  const explicit = /^(?:please\s+)?(?:my name is|call me)\s+([^\r\n]+)$/i.exec(value)?.[1]?.trim();
  if (explicit) return /^my name is /i.test(value) ? explicit : explicit.replace(/[.!]$/, '');
  if (/^(?:hi|hello|hey|thanks|thank you|help|skip|yes|no|good morning|good afternoon|good evening)$/i.test(value)) return undefined;
  return value.length <= MAX_DISPLAY_NAME && /^[\p{Lu}][\p{L}\p{M}'’.-]+(?: [\p{Lu}][\p{L}\p{M}'’.-]*){0,2}$/u.test(value)
    ? value : undefined;
}
