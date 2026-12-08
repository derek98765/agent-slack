import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Hono } from 'hono';
import {
  FIRST_CHAT_NAME_SKIP_REPLY, FIRST_CHAT_REPLY_TYPING_MS, MAIN_CHANNEL_TITLE, MAX_DISPLAY_NAME, PM_ID, STARTER_AGENTS, TASK_AGENT_TURNS,
  firstChatStarterSelection, firstChatTaskPrompt, firstChatTeamOffer, firstChatTeamReply, firstChatWelcome, sameAgentName, setupNameAnswer, setupTeamAnswer,
  type Agent, type SetupDraft, type SetupState, type Workspace,
} from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { ensureMainChannel, projectStarterIds } from './channels.ts';
import { isPortraitName, slugify } from './agents.ts';
import { createPm, createStarterAgents, ensureDm } from './seed.ts';
import { isSetupEngine, setupProviders, verifySetupProvider } from './setupProviders.ts';
import { projectLocation } from './workspaces.ts';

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
  const starterWorkspaceId = saved === 'task' || saved === 'done' ? await db.getSetting('first_run_workspace_id') : null;
  const conversations = chief && (step || starterWorkspaceId) ? await db.conversationsForAgent(chief.id) : [];
  const conversationId = conversations.find((c) => c.kind === 'direct')?.id ?? null;
  return { page: 'app', guidedStep: step, conversationId, chiefEngine: chief?.engine ?? null, ...(starterWorkspaceId && { starterWorkspaceId }) };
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
        const { main, hqGeneral } = await db.sql.tx(async () => {
          const path = opts.projectPath?.() ?? join((await projectLocation(db)).path, title);
          const project = await startFirstProject(db, path);
          await db.setSetting('first_run_workspace_id', project.id);
          await db.setSetting('starter_agent_ids', '[]');
          const main = await ensureMainChannel(db, project, []);
          // A setup retry reuses this channel. After setup, it can be deleted like any other HQ channel.
          const existing = (await db.channelsWithoutProject()).find((channel) => channel.title === MAIN_CHANNEL_TITLE);
          const general = existing ?? await db.createConversation({
            kind: 'group', title: MAIN_CHANNEL_TITLE, mode: 'discuss', maxAgentTurns: TASK_AGENT_TURNS,
          });
          await db.addMember(general.id, configured.id);
          return { main, hqGeneral: (await db.getConversation(general.id))! };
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
        bus.emit({ type: 'conversation.created', conversation: hqGeneral });
        bus.emit({ type: 'workspaces.changed' });
      }
      bus.emit({ type: 'agents.changed' });
      return c.json(await firstRunState(db));
    } finally {
      provisioning = false;
    }
  });
  app.post('/api/setup/advance', async (c) => {
    const body = await c.req.json<{ step?: string; starterNames?: unknown }>().catch(() => null);
    const step = body?.step;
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
      const names = step === 'team' ? firstChatStarterSelection(body?.starterNames) : [];
      if (!names) return c.json({ error: 'Select at least one suggested agent.' }, 400);
      await resolveTeamOffer(db, bus, chief, dm.id, names, firstChatTeamReply(names.length));
    } else {
      const introduction = await db.sql.tx(async () => {
        if (await db.getSetting('guided_setup_step', true) !== 'name') return;
        const reply = await db.insertMessage({ conversationId: dm.id, sender: 'user', text: FIRST_CHAT_NAME_SKIP_REPLY });
        const prompt = await db.insertMessage({ conversationId: dm.id, agentId: chief.id, sender: 'agent', text: firstChatTeamOffer() });
        await db.setSetting('guided_setup_step', 'team');
        return { reply, prompt };
      });
      if (introduction) {
        bus.emit({ type: 'message.created', message: introduction.reply });
        bus.emit({ type: 'message.created', message: introduction.prompt, typingMs: FIRST_CHAT_REPLY_TYPING_MS });
        bus.emit({ type: 'setup.changed' });
      }
    }
    return c.json(await firstRunState(db));
  });
  app.post('/api/setup/starter-agent', async (c) => {
    const body = await c.req.json<{ name?: unknown }>().catch(() => null);
    const names = firstChatStarterSelection([body?.name]);
    if (!names) return c.json({ error: 'Choose a suggested agent.' }, 400);
    const main = await db.sql.tx(async () => {
      const step = await db.getSetting('guided_setup_step', true);
      if (step !== 'task' && step !== 'done') return null;
      const chief = db.admin();
      const project = await starterWorkspace(db);
      if (!chief || !project) return null;
      return addTeamToWorkspace(db, chief, names, project);
    });
    if (!main) return c.json({ error: 'The starter team is unavailable.' }, 409);
    bus.emit({ type: 'conversation.changed', conversation: main });
    bus.emit({ type: 'agents.changed' });
    return c.json(main);
  });
}

async function starterWorkspace(db: Db) {
  const workspaceId = await db.getSetting('first_run_workspace_id');
  return workspaceId ? db.getWorkspace(workspaceId) : null;
}

async function addTeamToWorkspace(db: Db, chief: Agent, names: string[], project: Workspace | null) {
  const previous = await projectStarterIds(db);
  const starters = await createStarterAgents(db, { engine: chief.engine, model: chief.model }, names);
  const ids = starters.map((agent) => agent.id);
  await db.setSetting('starter_agent_ids', JSON.stringify([...new Set([...previous, ...ids])]));
  return project ? ensureMainChannel(db, project, ids) : null;
}

/** Answers the team offer: adds `names` (none: skipped), posts the user's `said` and the next question. Returns the
 *  user's message, or undefined when the offer is no longer waiting. */
async function resolveTeamOffer(db: Db, bus: EventBus, chief: Agent, dmId: string, names: string[], said: string) {
  const resolved = await db.sql.tx(async () => {
    if (await db.getSetting('guided_setup_step', true) !== 'team') return;
    const main = names.length ? await addTeamToWorkspace(db, chief, names, await starterWorkspace(db)) : null;
    const reply = await db.insertMessage({ conversationId: dmId, sender: 'user', text: said });
    const prompt = await db.insertMessage({ conversationId: dmId, agentId: chief.id, sender: 'agent', text: firstChatTaskPrompt(names.length > 0) });
    await db.setSetting('guided_setup_step', 'task');
    return { main, reply, prompt };
  });
  if (!resolved) return;
  if (resolved.main) bus.emit({ type: 'conversation.changed', conversation: resolved.main });
  if (names.length) bus.emit({ type: 'agents.changed' });
  bus.emit({ type: 'message.created', message: resolved.reply });
  bus.emit({ type: 'message.created', message: resolved.prompt, typingMs: FIRST_CHAT_REPLY_TYPING_MS });
  bus.emit({ type: 'setup.changed' });
  return resolved.reply;
}

/** A typed "add all" or "skip" in the Manager chat while the team offer waits. */
export async function postFirstChatTeam(db: Db, bus: EventBus, conversationId: string, chief: Agent, text: string) {
  const names = setupTeamAnswer(text);
  if (!names || await db.getSetting('guided_setup_step') !== 'team') return;
  return resolveTeamOffer(db, bus, chief, conversationId, names, text);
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
