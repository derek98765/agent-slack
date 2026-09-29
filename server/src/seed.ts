import { ASSISTANT_ID, BUILT_IN_TEMPLATES, ENGINES, PM_ID, sameAgentName, type Agent } from 'shared';
import { slugify } from './agents.ts';
import type { Db } from './db.ts';

export { ASSISTANT_ID, PM_ID };

/** The agents a new install starts with, besides the Assistant and the PM (stage 30 templates). */
export const STARTER_TEMPLATES = ['developer', 'ux-ui-designer', 'qa-reviewer'];

/** First boot: a few starter agents from the templates, each with its direct chat, so the app isn't empty. Only ever
 *  once: a folder that looks empty later (a restart mid-edit, or the user deleted every agent) doesn't bring them back.
 *  An install that already has agents or conversations gets nothing new. The Assistant and PM come from their own
 *  ensure functions, so run this first. */
export async function ensureSeed(db: Db): Promise<void> {
  if (await db.getSetting('seeded')) return;
  await db.setSetting('seeded', '1');
  if (db.listAgents().some((a) => a.id !== PM_ID && a.id !== ASSISTANT_ID) || (await db.listConversations()).length) return;
  for (const id of STARTER_TEMPLATES) {
    const t = BUILT_IN_TEMPLATES.find((x) => x.id === id)!;
    const agent = db.createAgent({
      name: t.name, avatar: t.avatar, description: t.description, persona: t.persona, language: t.language, replyLength: t.replyLength,
      tone: t.tone, engine: t.engine, model: t.model, sandbox: t.sandbox, networkAccess: t.networkAccess,
      askPatterns: t.askPatterns, disallowedTools: t.disallowedTools, maxBudgetUsd: t.maxBudgetUsd,
    });
    const conv = await db.createConversation({ kind: 'direct', title: agent.name });
    await db.addMember(conv.id, agent.id);
  }
}

/** Recreates the PM whenever its AGENT.md is missing (fresh install, or someone removed the file), and makes sure it has
 *  a direct chat so its persona and model can be edited from Details like any other agent. */
export async function ensurePm(db: Db): Promise<Agent> {
  const agent = db.getAgent(PM_ID) ?? createPm(db);
  await ensureDm(db, agent);
  return agent;
}

/** Makes sure the Assistant exists, with its direct chat. On the first start after stage 31, the old seed's agent named
 *  "Assistant" becomes it (its id changes to `assistant`, and its chats, memory and settings go with it); without one,
 *  a fresh Assistant is made. Its engine is always Claude: a hand edit to another engine is put back. */
export async function ensureAssistant(db: Db): Promise<Agent> {
  let agent = db.getAgent(ASSISTANT_ID);
  if (!agent) {
    const old = db.listAgents().find((a) => a.id !== PM_ID && sameAgentName(a.name, 'Assistant'));
    if (old) {
      await db.renameAgentId(old.id, ASSISTANT_ID);
      // The old seed was a generic coding helper: it gets the Assistant's job. Name, avatar, model and a persona the
      // user wrote stay as they were.
      agent = db.updateAgent(ASSISTANT_ID, {
        description: ASSISTANT_DESCRIPTION, engine: 'claude',
        ...(old.persona.trim() === OLD_SEED_PERSONA || !old.persona.trim() ? { persona: ASSISTANT_PERSONA } : {}),
        ...(old.engine !== 'claude' ? { model: null } : {}),
      })!;
    } else {
      agent = createAssistant(db);
    }
  } else if (!ENGINES[agent.engine].assistant) {
    agent = db.updateAgent(ASSISTANT_ID, { engine: 'claude', model: null })!;
  }
  await ensureDm(db, agent);
  return agent;
}

async function ensureDm(db: Db, agent: Agent): Promise<void> {
  if ((await db.conversationsForAgent(agent.id)).some((c) => c.kind === 'direct')) return;
  const conv = await db.createConversation({ kind: 'direct', title: agent.name });
  await db.addMember(conv.id, agent.id);
}

export const ASSISTANT_DESCRIPTION = 'Your personal assistant. Knows the app and sets it up for you: workspaces, agents, teams, channels and tasks.';

/** The editable part. What the app is and how to set it up is always added to its prompt (prompt.ts), so editing the
 *  persona never makes it forget the app. */
export const ASSISTANT_PERSONA = 'A friendly, patient personal assistant. Explains the app in plain words and sets things up for the user.';
/** The old seed's persona: a migrated Assistant that still has it gets the new one. */
const OLD_SEED_PERSONA = 'A friendly, concise general-purpose coding assistant.';

function createAssistant(db: Db): Agent {
  const ts = new Date().toISOString();
  const agent: Agent = {
    id: ASSISTANT_ID, name: 'Assistant', slug: slugify('Assistant'), avatar: '✨',
    description: ASSISTANT_DESCRIPTION, persona: ASSISTANT_PERSONA,
    language: null, replyLength: 'concise', tone: null, engine: 'claude', model: 'sonnet', sandbox: 'workspace-write', networkAccess: false, mindId: null,
    disallowedTools: [], askPatterns: ['Bash(rm *)', 'Bash(git push *)'], alwaysAllow: [], maxBudgetUsd: null,
    createdAt: ts, updatedAt: ts,
  };
  db.agents.put(agent);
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
