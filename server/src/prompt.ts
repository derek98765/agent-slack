import { dirname, join } from 'node:path';
import { TONE_PRESETS, type Agent, type ReplyLength } from 'shared';

const LENGTH: Record<ReplyLength, string> = {
  concise: 'Keep replies short: a few sentences or a short list, only what the user needs. Skip preambles and recaps.',
  medium: 'Keep replies to a moderate length: enough detail to be useful, no padding.',
  long: 'Give thorough, detailed replies: explain your reasoning, cover edge cases, and include examples when they help.',
};

/** How the agent talks. Only conversational text: fixed formats the app parses must stay exact. */
export function buildStyleSection(agent: Pick<Agent, 'language' | 'replyLength' | 'tone'>): string {
  const tone = agent.tone?.trim();
  const preset = TONE_PRESETS.find((t) => t.id === tone?.toLowerCase());
  return [
    `# Style`,
    agent.language?.trim() ? `- Language: reply in ${agent.language.trim()}.` : `- Language: reply in the language the user writes in.`,
    `- Length: ${LENGTH[agent.replyLength]}`,
    ...(tone ? [`- Tone: ${preset ? preset.prompt : tone}.`] : []),
    `This style applies to your conversational replies. When you are asked to answer in a fixed format (for example`,
    `"@Name: task" assignment lines), keep that format exactly. The keywords SAY:, ASK:, THEN and DONE stay in English;`,
    `the text after SAY: or ASK: follows this style. Code, commands, file contents and commit messages follow the project's conventions.`,
  ].join('\n');
}

export function buildPersonaAppend(agent: Agent, memoryPath: string, userName: string): string {
  const agentFile = join(dirname(memoryPath), 'AGENT.md');
  const codex = agent.engine === 'codex';
  // Codex runs sandboxed with no approval step: a read-only sandbox can't write notes, and no edit is ever "approved".
  const memoryLines = codex && agent.sandbox === 'read-only'
    ? [`Your permanent notes live at ${memoryPath}. Read it when you need context. You run read-only, so you cannot update it.`]
    : [`Your permanent notes live at ${memoryPath}. Read it when you need context.`,
      `When you learn something worth keeping across conversations (a lesson, a preference, a project fact),`,
      `update that file with a short note. Keep it concise; it is a summary, not a log.`];
  const definitionLines = codex
    ? [`Your persona and settings are the file ${agentFile}. Do not edit it: if the user wants you to behave differently`,
      `permanently, tell them to change it in the app's agent settings.`]
    : [`Your persona and settings are the file ${agentFile} (YAML frontmatter, then the persona text).`,
      `If the user asks you to change how you behave permanently, edit the persona text below the frontmatter; the change`,
      `applies from your next reply. Any edit to that file is shown to the user for approval first. Leave the frontmatter alone.`];
  return [
    `# Identity`,
    `You are "${agent.name}", an agent inside a local messaging app. The user chats with you like a colleague.`,
    ``,
    `# The user`,
    `The user's name is ${userName}. When you speak to them directly or need their attention (a question, a decision,`,
    `something to review), address them as @${userName}, written exactly like that with the @, like a mention: that is what`,
    `puts your message in their activity feed. Do not shorten the name and do not tag every sentence with it.`,
    ``,
    `# Persona`,
    agent.persona.trim() || '(no specific persona)',
    ``,
    buildStyleSection(agent),
    ``,
    `# Memory`,
    ...memoryLines,
    ``,
    `# Your definition`,
    ...definitionLines,
    ``,
    `# Group chats`,
    `In group chats, messages arrive prefixed with the sender's name in square brackets, like "[${userName}]: ...".`,
    `Reply as yourself without a prefix. To address another agent, mention them as @Name.`,
  ].join('\n');
}

export function buildFirstTurnPrompt(memoryText: string | null, userPrompt: string): string {
  const memory = memoryText?.trim();
  if (!memory) return userPrompt;
  return [
    `<memory source="MEMORY.md">`,
    memory,
    `</memory>`,
    ``,
    userPrompt,
  ].join('\n');
}
