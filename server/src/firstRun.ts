import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Hono } from 'hono';
import { BUILT_IN_TEMPLATES, PM_ID, sameAgentName, type Agent, type SetupDraft, type SetupState } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { ensureMainChannel } from './channels.ts';
import { isPortraitName, slugify } from './agents.ts';
import { createPm, ensureDm, STARTER_TEMPLATES } from './seed.ts';
import { isSetupEngine, setupProviders, verifySetupProvider } from './setupProviders.ts';

export const initialWorkspacePath = () => join(homedir(), 'Agent Chat', 'My Workspace');
const title = 'My Workspace';

export async function needsFirstRun(db: Db): Promise<boolean> {
  if (await db.getSetting('seeded')) return false;
  if (await db.getSetting('first_run_started')) return true;
  return !db.listAgents().length && !(await db.listConversations()).length && !(await db.listWorkspaces()).length;
}

export async function firstRunState(db: Db): Promise<SetupState> {
  if (await needsFirstRun(db)) return { page: await db.getSetting('first_run_started') ? 'provider' : 'welcome' };
  const saved = await db.getSetting('guided_setup_step');
  const step = saved === 'name' || saved === 'agents' || saved === 'project' ? saved : null;
  const chief = db.admin();
  const conversations = chief && step ? await db.conversationsForAgent(chief.id) : [];
  const conversationId = conversations.find((c) => c.kind === 'direct')?.id ?? null;
  return { page: 'app', guidedStep: step, conversationId, chiefEngine: chief?.engine ?? null };
}

function parseDraft(value: Partial<SetupDraft>): SetupDraft | null {
  const { name, description, avatar, portrait, engine, model, repair } = value;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 60 || !slugify(name)) return null;
  if (typeof description !== 'string' || description.length > 2000 || typeof avatar !== 'string' || avatar.length > 32) return null;
  if (portrait !== null && (typeof portrait !== 'string' || !isPortraitName(portrait))) return null;
  if (!isSetupEngine(engine) || typeof model !== 'string' || !/^[\w./:-]{1,100}$/.test(model)) return null;
  return { name: name.trim(), description: description.trim(), avatar: avatar.trim() || '📋', portrait, engine, model, repair: repair === true };
}

async function startFirstProject(db: Db, path: string) {
  mkdirSync(path, { recursive: true });
  const existing = (await db.listWorkspaces()).find((project) => project.path === path);
  const project = existing ?? await db.createWorkspace({ name: title, path });
  await db.setSetting('selected_workspace_id', project.id);
  return project;
}

async function createStarterAgents(db: Db, draft: SetupDraft): Promise<Agent[]> {
  const agents: Agent[] = [];
  for (const id of STARTER_TEMPLATES) {
    const template = BUILT_IN_TEMPLATES.find((candidate) => candidate.id === id)!;
    const existing = db.listAgents().find((agent) => sameAgentName(agent.name, template.name));
    const agent = existing ?? db.createAgent({
      name: template.name, description: template.description, persona: template.persona, avatar: template.avatar,
      language: template.language, replyLength: template.replyLength, tone: template.tone,
      engine: draft.engine, model: draft.model, sandbox: 'workspace-write',
      askPatterns: template.askPatterns, disallowedTools: template.disallowedTools, maxBudgetUsd: template.maxBudgetUsd,
    });
    await ensureDm(db, agent);
    agents.push(agent);
  }
  return agents;
}

export function addFirstRunRoutes(app: Hono, db: Db, bus: EventBus, opts: {
  projectPath?: () => string;
  verify?: typeof verifySetupProvider;
  isBusy?: (agentId: string) => boolean;
  repairProvider?: (agent: Agent, draft: SetupDraft) => Promise<void>;
}): void {
  let provisioning = false;
  app.get('/api/setup', async (c) => c.json(await firstRunState(db)));
  app.get('/api/setup/providers', async (c) => {
    try {
      return c.json(await setupProviders(c.req.query('fresh') === 'true'));
    } catch {
      return c.json({ error: 'Could not check the providers. Check again.' }, 503);
    }
  });
  app.post('/api/setup/start', async (c) => {
    if (await needsFirstRun(db)) await db.setSetting('first_run_started', '1');
    return c.json(await firstRunState(db));
  });
  app.post('/api/setup/complete', async (c) => {
    const body = await c.req.json<Partial<SetupDraft>>().catch(() => ({}));
    const draft = parseDraft(body);
    if (!draft) return c.json({ error: 'Enter a name and choose a supported provider and model.' }, 400);
    if (provisioning) return c.json({ error: 'Setup is already running.' }, 409);
    provisioning = true;
    try {
      const initial = await needsFirstRun(db);
      const chief = db.admin();
      if (!initial && !draft.repair) return c.json(await firstRunState(db));
      if (initial && STARTER_TEMPLATES.some((id) => sameAgentName(BUILT_IN_TEMPLATES.find((t) => t.id === id)!.name, draft.name))) {
        return c.json({ error: 'Choose a name different from Developer, UX UI Designer and QA Reviewer.' }, 400);
      }
      if (!initial && (!chief || opts.isBusy?.(chief.id))) return c.json({ error: 'Wait for the Chief of Staff to finish its current work.' }, 409);
      const checked = await (opts.verify ?? verifySetupProvider)(draft.engine, draft.model, c.req.raw.signal);
      if ('error' in checked) return c.json(checked, 422);
      if (!initial && chief) {
        const current = db.admin();
        if (!current || current.id !== chief.id || opts.isBusy?.(current.id)) {
          return c.json({ error: 'The Chief of Staff changed or is busy. Check again and retry.' }, 409);
        }
        if (!opts.repairProvider) return c.json({ error: 'Provider changes are unavailable.' }, 409);
        await opts.repairProvider(current, draft);
      } else {
        await db.setSetting('first_run_started', '1');
        const pm = db.getAgent(PM_ID) ?? createPm(db);
        const configured = db.updateAgent(pm.id, {
          name: draft.name, description: draft.description, avatar: draft.avatar, portrait: draft.portrait,
          engine: draft.engine, model: draft.model, sandbox: 'workspace-write',
        })!;
        await ensureDm(db, configured);
        await db.setSetting('admin_id', configured.id);
        await db.loadAdmin();
        const starters = await createStarterAgents(db, draft);
        const starterIds = starters.map((agent) => agent.id);
        const main = await db.sql.tx(async () => {
          const project = await startFirstProject(db, (opts.projectPath ?? initialWorkspacePath)());
          await db.setSetting('starter_agent_ids', JSON.stringify(starterIds));
          return ensureMainChannel(db, project, starterIds);
        });
        const dm = (await db.conversationsForAgent(configured.id)).find((item) => item.kind === 'direct');
        if (dm && !(await db.listMessages(dm.id)).length) {
          const text = `Hi, I’m ${configured.name}, your Chief of Staff. What should I call you?`;
          const message = await db.insertMessage({ conversationId: dm.id, agentId: configured.id, sender: 'agent', text, blocks: [{ type: 'text', text }] });
          bus.emit({ type: 'message.created', message });
        }
        await db.setSetting('guided_setup_step', 'name');
        await db.setSetting('seeded', '1');
        await db.setSetting('first_run_started', null);
        bus.emit({ type: 'conversation.created', conversation: main });
        bus.emit({ type: 'workspaces.changed' });
      }
      bus.emit({ type: 'agents.changed' });
      return c.json(await firstRunState(db));
    } finally {
      provisioning = false;
    }
  });
  app.post('/api/setup/advance', async (c) => {
    const { step } = await c.req.json<{ step?: string }>().catch(() => ({ step: undefined }));
    if (step !== 'name' && step !== 'agents' && step !== 'project') return c.json({ error: 'Unknown setup step.' }, 400);
    if ((await db.getSetting('guided_setup_step')) === step) {
      await db.setSetting('guided_setup_step', step === 'name' ? 'agents' : step === 'agents' ? 'project' : 'done');
    }
    return c.json(await firstRunState(db));
  });
}

/** Recognize a short name in the name step while leaving ordinary questions to the Chief. */
export function setupNameAnswer(text: string): string | undefined {
  const value = text.trim();
  const explicit = /^(?:please\s+)?(?:call me|my name is)\s+([^\n.!?]{1,48})[.!]?$/i.exec(value)?.[1]?.trim();
  if (explicit) return explicit;
  if (/^(?:hi|hello|hey|thanks|thank you|help|skip|yes|no|good morning|good afternoon|good evening)$/i.test(value)) return undefined;
  return value.length <= 48 && /^[\p{Lu}][\p{L}\p{M}'’.-]+(?: [\p{Lu}][\p{L}\p{M}'’.-]*){0,2}$/u.test(value)
    ? value : undefined;
}
