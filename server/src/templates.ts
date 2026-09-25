import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILT_IN_TEMPLATES, type Agent, type AgentTemplate } from 'shared';
import { AGENT_FILE, parseAgentFile, serializeAgent, slugify } from './agents.ts';

const USER = 'user:';

/** The agent-shaped fields a template carries (no id, dates or memory). */
function fromAgent(id: string, a: Agent): AgentTemplate {
  return {
    id, builtIn: false, group: 'Yours', name: a.name, avatar: a.avatar.startsWith('file:') ? '' : a.avatar, description: a.description,
    persona: a.persona, language: a.language, replyLength: a.replyLength, tone: a.tone, engine: a.engine, model: a.model,
    sandbox: a.sandbox, networkAccess: a.networkAccess, askPatterns: a.askPatterns, disallowedTools: a.disallowedTools, maxBudgetUsd: a.maxBudgetUsd,
  };
}

/** Your own templates: data/templates/<folder>/AGENT.md, in the same format as an agent's file. */
export class TemplateStore {
  constructor(readonly dir: string) {}

  /** Built-in templates first, then yours sorted by name. A file that can't be read is skipped. */
  list(): AgentTemplate[] {
    const mine: AgentTemplate[] = [];
    if (existsSync(this.dir)) {
      for (const entry of readdirSync(this.dir, { withFileTypes: true })) {
        const p = join(this.dir, entry.name, AGENT_FILE);
        if (!entry.isDirectory() || !existsSync(p)) continue;
        try { mine.push(fromAgent(USER + entry.name, parseAgentFile(entry.name, readFileSync(p, 'utf8')))); }
        catch (e) { console.error(`skipping template ${p}: ${e instanceof Error ? e.message : String(e)}`); }
      }
    }
    return [...BUILT_IN_TEMPLATES, ...mine.sort((x, y) => x.name.localeCompare(y.name))];
  }

  get(id: string): AgentTemplate | null { return this.list().find((t) => t.id === id) ?? null; }

  /** Writes an agent as a new template. The folder is named after the agent, numbered when that name is in use. */
  saveFrom(agent: Agent): AgentTemplate {
    mkdirSync(this.dir, { recursive: true });
    const base = slugify(agent.name);
    let folder = base;
    for (let i = 2; existsSync(join(this.dir, folder)); i++) folder = `${base}-${i}`;
    mkdirSync(join(this.dir, folder));
    const ts = new Date().toISOString();
    // An uploaded image stays with the agent; the template falls back to the initial.
    const copy: Agent = { ...agent, avatar: agent.avatar.startsWith('file:') ? '' : agent.avatar, alwaysAllow: [], createdAt: ts, updatedAt: ts };
    writeFileSync(join(this.dir, folder, AGENT_FILE), serializeAgent(copy));
    return fromAgent(USER + folder, copy);
  }
}
