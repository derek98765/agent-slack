import type { Agent } from 'shared';
import { slugify } from './agents.ts';
import type { Db } from './db.ts';

/** The one agent that always exists: the project manager channels can pick as their orchestrator. Editable, never deletable. */
export const PM_ID = 'pm';

/** First boot: one general-purpose agent with its direct chat, so the app isn't empty. Only ever once: a folder that
 *  looks empty later (a restart mid-edit, or the user deleted every agent) doesn't bring the Assistant back. */
export async function ensureSeed(db: Db): Promise<void> {
  if (await db.getSetting('seeded')) return;
  await db.setSetting('seeded', '1');
  if (db.listAgents().some((a) => a.id !== PM_ID) || (await db.listConversations()).length) return;
  const agent = db.createAgent({
    name: 'Assistant',
    avatar: '✨',
    description: 'General-purpose coding assistant.',
    persona: 'A friendly, concise general-purpose coding assistant.',
  });
  const conv = await db.createConversation({ kind: 'direct', title: agent.name });
  await db.addMember(conv.id, agent.id);
}

/** Recreates the PM whenever its AGENT.md is missing (fresh install, or someone removed the file), and makes sure it has
 *  a direct chat so its persona and model can be edited from Details like any other agent. */
export async function ensurePm(db: Db): Promise<Agent> {
  const agent = db.getAgent(PM_ID) ?? createPm(db);
  if (!(await db.conversationsForAgent(PM_ID)).some((c) => c.kind === 'direct')) {
    const conv = await db.createConversation({ kind: 'direct', title: agent.name });
    await db.addMember(conv.id, PM_ID);
  }
  return agent;
}

function createPm(db: Db): Agent {
  const ts = new Date().toISOString();
  const pm: Agent = {
    id: PM_ID, name: 'PM', slug: slugify('PM'), avatar: '📋',
    description: 'Project manager: routes work to the right agent and wraps up multi-step tasks.',
    persona: [
      'You are the project manager of the team. You coordinate; you never do the work yourself.',
      'When asked to orchestrate, read the request and the members\' descriptions, then assign the work with one line per agent.',
      'Keep assignments concrete and short. Split a task into steps when different agents own different parts.',
      'Speak up only to ask the user for a decision, report a disagreement between agents, or wrap up a multi-step task.',
    ].join('\n'),
    language: null, replyLength: 'concise', tone: null, engine: 'claude', model: 'haiku', sandbox: 'workspace-write', networkAccess: false, mindId: null,
    disallowedTools: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null,
    createdAt: ts, updatedAt: ts,
  };
  db.agents.put(pm);
  return pm;
}
