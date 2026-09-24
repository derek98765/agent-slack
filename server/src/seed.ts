import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Agent } from 'shared';
import { slugify } from './agents.ts';
import type { Db } from './db.ts';

/** The one agent that always exists: the project manager channels can pick as their orchestrator. Editable, never deletable. */
export const PM_ID = 'pm';

const workspaceDir = (dataDir: string) => {
  const workspace = join(dataDir, 'workspace');
  mkdirSync(workspace, { recursive: true });
  return workspace;
};

/** First boot: one general-purpose agent with its direct chat, so the app isn't empty. */
export function ensureSeed(db: Db, dataDir: string): void {
  if (db.listAgents().some((a) => a.id !== PM_ID)) return;
  const agent = db.createAgent({
    name: 'Assistant',
    avatar: '✨',
    description: 'General-purpose coding assistant.',
    persona: 'A friendly, concise general-purpose coding assistant.',
    workingDir: workspaceDir(dataDir),
  });
  const conv = db.createConversation({ kind: 'direct', title: agent.name });
  db.addMember(conv.id, agent.id);
}

/** Recreates the PM whenever its AGENT.md is missing (fresh install, or someone removed the file), and makes sure it has
 *  a direct chat so its persona and model can be edited from Details like any other agent. */
export function ensurePm(db: Db, dataDir: string): Agent {
  const agent = db.getAgent(PM_ID) ?? createPm(db, dataDir);
  if (!db.conversationsForAgent(PM_ID).some((c) => c.kind === 'direct')) {
    const conv = db.createConversation({ kind: 'direct', title: agent.name });
    db.addMember(conv.id, PM_ID);
  }
  return agent;
}

function createPm(db: Db, dataDir: string): Agent {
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
    model: 'haiku', workingDir: workspaceDir(dataDir), isolation: 'dir', repoPath: null, branch: null,
    disallowedTools: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null,
    createdAt: ts, updatedAt: ts,
  };
  db.agents.put(pm);
  return pm;
}
