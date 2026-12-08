import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Hono } from 'hono';
import {
  FIRST_CHAT_TASK_PROMPT, MAX_DISPLAY_NAME, PM_ID, STARTER_AGENTS,
  firstChatTeamOffer, firstChatWelcome, sameAgentName, setupNameAnswer,
  type Agent, type SetupDraft, type SetupState,
} from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { ensureMainChannel } from './channels.ts';
import { isPortraitName, slugify } from './agents.ts';
import { createPm, createStarterAgents, ensureDm } from './seed.ts';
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
  const step = saved === 'name' || saved === 'team' || saved === 'task' ? saved : null;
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
  return existing ?? await db.createWorkspace({ name: title, path });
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
      if (initial && STARTER_AGENTS.some(({ agent }) => sameAgentName(agent.name, draft.name))) {
        const names = new Intl.ListFormat('en').format(STARTER_AGENTS.map(({ agent }) => agent.name));
        return c.json({ error: `Choose a name different from ${names}.` }, 400);
      }
      if (!initial && (!chief || opts.isBusy?.(chief.id))) return c.json({ error: 'Wait for the Manager to finish its current work.' }, 409);
      const checked = await (opts.verify ?? verifySetupProvider)(draft.engine, draft.model, c.req.raw.signal);
      if ('error' in checked) return c.json(checked, 422);
      if (!initial && chief) {
        const current = db.admin();
        if (!current || current.id !== chief.id || opts.isBusy?.(current.id)) {
          return c.json({ error: 'The Manager changed or is busy. Check again and retry.' }, 409);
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
        const main = await db.sql.tx(async () => {
          const project = await startFirstProject(db, (opts.projectPath ?? initialWorkspacePath)());
          await db.setSetting('first_run_workspace_id', project.id);
          await db.setSetting('starter_agent_ids', '[]');
          return ensureMainChannel(db, project, []);
        });
        const dm = (await db.conversationsForAgent(configured.id)).find((item) => item.kind === 'direct');
        if (dm && !(await db.listMessages(dm.id)).length) {
          const text = firstChatWelcome(configured.name);
          const message = await db.insertMessage({ conversationId: dm.id, agentId: configured.id, sender: 'agent', text });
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
    if (step === 'finish-task') {
      await finishFirstChatTask(db, bus);
      return c.json(await firstRunState(db));
    }
    if (step !== 'name' && step !== 'team' && step !== 'dismiss-team') return c.json({ error: 'Unknown setup step.' }, 400);
    const chief = db.admin();
    if (!chief) return c.json(await firstRunState(db));
    const dm = (await db.conversationsForAgent(chief.id)).find((item) => item.kind === 'direct');
    if (!dm) return c.json(await firstRunState(db));
    if (step !== 'name') {
      const resolved = await db.sql.tx(async () => {
        if (await db.getSetting('guided_setup_step', true) !== 'team') return;
        const main = step === 'team' ? await addTeamToWorkspace(db, chief) : null;
        const prompt = await db.insertMessage({ conversationId: dm.id, agentId: chief.id, sender: 'agent', text: FIRST_CHAT_TASK_PROMPT });
        await db.setSetting('guided_setup_step', 'task');
        return { main, prompt };
      });
      if (resolved) {
        if (resolved.main) bus.emit({ type: 'conversation.changed', conversation: resolved.main });
        if (step === 'team') bus.emit({ type: 'agents.changed' });
        bus.emit({ type: 'message.created', message: resolved.prompt });
        bus.emit({ type: 'setup.changed' });
      }
    } else {
      const prompt = await db.sql.tx(async () => {
        if (await db.getSetting('guided_setup_step', true) !== 'name') return;
        await db.setSetting('guided_setup_step', 'team');
        return db.insertMessage({ conversationId: dm.id, agentId: chief.id, sender: 'agent', text: firstChatTeamOffer() });
      });
      if (prompt) {
        bus.emit({ type: 'message.created', message: prompt });
        bus.emit({ type: 'setup.changed' });
      }
    }
    return c.json(await firstRunState(db));
  });
}

async function addTeamToWorkspace(db: Db, chief: Agent) {
  const starters = await createStarterAgents(db, { engine: chief.engine, model: chief.model });
  const ids = starters.map((agent) => agent.id);
  const workspaceId = await db.getSetting('first_run_workspace_id');
  const project = workspaceId ? await db.getWorkspace(workspaceId) : null;
  await db.setSetting('starter_agent_ids', JSON.stringify(ids));
  return project ? ensureMainChannel(db, project, ids) : null;
}

export async function finishFirstChatTask(db: Db, bus: EventBus): Promise<void> {
  if (await db.getSetting('guided_setup_step') !== 'task') return;
  const finished = await db.sql.tx(async () => {
    if (await db.getSetting('guided_setup_step', true) !== 'task') return false;
    await db.setSetting('guided_setup_step', 'done');
    return true;
  });
  if (finished) bus.emit({ type: 'setup.changed' });
}

export async function postFirstChatName(db: Db, conversationId: string, agentId: string, text: string) {
  const displayName = setupNameAnswer(text)?.replace(/\s+/g, ' ').trim();
  if (!displayName || await db.getSetting('guided_setup_step') !== 'name') return;
  return db.sql.tx(async () => {
    if (await db.getSetting('guided_setup_step', true) !== 'name') return;
    if (displayName.length > MAX_DISPLAY_NAME || displayName.startsWith('@')) {
      return { error: `Enter a name of up to ${MAX_DISPLAY_NAME} characters that doesn’t start with @.` };
    }
    await db.setSetting('display_name', displayName);
    const message = await db.insertMessage({ conversationId, sender: 'user', text });
    const reply = await db.insertMessage({ conversationId, agentId, sender: 'agent', text: firstChatTeamOffer(displayName) });
    await db.setSetting('guided_setup_step', 'team');
    return { message, reply };
  });
}
