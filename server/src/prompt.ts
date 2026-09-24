import { dirname, join } from 'node:path';
import type { Agent } from 'shared';

export function buildPersonaAppend(agent: Agent, memoryPath: string): string {
  const agentFile = join(dirname(memoryPath), 'AGENT.md');
  return [
    `# Identity`,
    `You are "${agent.name}", an agent inside a local messaging app. The user chats with you like a colleague.`,
    ``,
    `# Persona`,
    agent.persona.trim() || '(no specific persona)',
    ``,
    `# Memory`,
    `Your permanent notes live at ${memoryPath}. Read it when you need context.`,
    `When you learn something worth keeping across conversations (a lesson, a preference, a project fact),`,
    `update that file with a short note. Keep it concise; it is a summary, not a log.`,
    ``,
    `# Your definition`,
    `Your persona and settings are the file ${agentFile} (YAML frontmatter, then the persona text).`,
    `If the user asks you to change how you behave permanently, edit the persona text below the frontmatter; the change`,
    `applies from your next reply. Any edit to that file is shown to the user for approval first. Leave the frontmatter alone.`,
    ``,
    `# Group chats`,
    `In group chats, messages arrive prefixed with the sender's name in square brackets, like "[Derek]: ...".`,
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
