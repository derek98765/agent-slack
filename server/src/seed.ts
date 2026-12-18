import { ASSISTANT_ID, PM_ID, PORTRAIT_AVATAR, STARTER_AGENTS, sameAgentName, workTeam, type Agent } from 'shared';
import { slugify } from './agents.ts';
import type { Db } from './db.ts';

export { ASSISTANT_ID, PM_ID };

/** First boot: the first-run build team (workTeam(['build'])), each with its direct chat, so the app isn't empty. Only
 *  ever once: a folder that looks empty later (a restart mid-edit, or the user deleted every agent) doesn't bring them
 *  back. An install that already has agents or conversations gets nothing new. The PM comes from ensureAdmin (admin.ts), so
 *  run this first. */
export async function ensureSeed(db: Db): Promise<void> {
  if (await db.getSetting('seeded')) return;
  await db.setSetting('seeded', '1');
  if (db.listAgents().some((a) => a.id !== PM_ID && a.id !== ASSISTANT_ID) || (await db.listConversations()).length) return;
  await createStarterAgents(db, undefined, workTeam(['build']));
}

/** A first-run retry reuses the agents it already created. */
export async function createStarterAgents(db: Db, provider?: Pick<Agent, 'engine' | 'model'>, names?: readonly string[]): Promise<Agent[]> {
  const agents: Agent[] = [];
  for (const { agent: starter } of STARTER_AGENTS) {
    if (names && !names.includes(starter.name)) continue;
    const existing = db.listAgents().find((agent) => sameAgentName(agent.name, starter.name));
    // An agent that needs a provider (2D Artist: Codex) is made there, on its template's model, not the Manager's.
    const on = starter.needsEngine ? { engine: starter.needsEngine, model: starter.model } : provider;
    const agent = existing ?? db.createAgent({ ...starter, ...on, avatar: PORTRAIT_AVATAR });
    await ensureDm(db, agent);
    agents.push(agent);
  }
  return agents;
}

/** Makes sure the agent has a direct chat. */
export async function ensureDm(db: Db, agent: Agent): Promise<void> {
  if ((await db.conversationsForAgent(agent.id)).some((c) => c.kind === 'direct')) return;
  const conv = await db.createConversation({ kind: 'direct', title: agent.name });
  await db.addMember(conv.id, agent.id);
}

/** The built-in PM, made on a fresh install (or when the admin badge has nobody to go to) as the admin. The Auto model
 *  (Claude's default): besides orchestrating every channel it sets up the app from its DM. It plans on Opus (stage 40). */
export function createPm(db: Db): Agent {
  const ts = new Date().toISOString();
  const pm: Agent = {
    id: PM_ID, name: 'PM', slug: slugify('PM'), avatar: '📋',
    description: 'Project manager: sets up the app for you, routes work to the right agent and wraps up multi-step tasks.',
    persona: [
      'You are the project manager of the team. You coordinate; you never do the work yourself.',
      'When asked to orchestrate, read the request and the members\' descriptions, then assign the work with one line per agent.',
      'Keep assignments concrete and short. Split a task into steps when different agents own different parts.',
      'Speak up only to ask the user for a decision, report a disagreement between agents, or wrap up a multi-step task.',
    ].join('\n'),
    language: null, replyLength: 'concise', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
    disallowedTools: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null,
    createdAt: ts, updatedAt: ts,
  };
  db.agents.put(pm);
  return pm;
}
