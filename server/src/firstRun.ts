import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Hono } from 'hono';
import {
  AGENT_ENGINES, FIRST_CHAT_NAME_SKIP_REPLY, FIRST_CHAT_REPLY_TYPING_MS, MAX_DISPLAY_NAME, PM_ID, STARTER_AGENTS, WORK_OPTIONS,
  firstChatClosing, firstChatRoster, firstChatStarterSelection, firstChatTeamOffer, firstChatTeamReply, firstChatWelcome, firstChatWorkPrompt,
  firstChatWorkReply, sameAgentName, setupNameAnswer, setupTeamAnswer, setupWorkAnswer, workTeam,
  type Agent, type AgentEngine, type Message, type SetupDraft, type SetupState, type WorkChoice, type Workspace,
} from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { ensureMainChannel, projectStarterIds } from './channels.ts';
import { isPortraitName, slugify } from './agents.ts';
import { createPm, createStarterAgents, ensureDm } from './seed.ts';
import { isSetupEngine, setupProviders, startProviderSetup, verifySetupProvider } from './setupProviders.ts';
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
  // Installs saved at the old `task` step (before the work question) count as done.
  const step = saved === 'name' || saved === 'work' || saved === 'team' ? saved : null;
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
  /** Whether a provider is connected on this laptop, for agents that need one (2D Artist: Codex). */
  providerReady?: ProviderReady;
}): void {
  const providerReady = opts.providerReady ?? isProviderReady;
  let provisioning = false;
  app.get('/api/setup', async (c) => c.json(await firstRunState(db)));
  app.get('/api/setup/providers', async (c) => {
    try {
      return c.json(await setupProviders(c.req.query('fresh') === 'true'));
    } catch {
      return c.json({ error: 'Could not check the providers. Check again.' }, 503);
    }
  });
  app.post('/api/setup/providers/:engine/connect', async (c) => {
    const engine = AGENT_ENGINES.find((id) => id === c.req.param('engine'));
    if (!engine) return c.json({ error: 'Unknown provider.' }, 400);
    try {
      const result = await startProviderSetup(engine);
      return 'error' in result ? c.json(result, 409) : c.json(result);
    } catch {
      return c.json({ error: 'Could not start setup in Terminal. Try again or use the manual steps.' }, 503);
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
          const path = opts.projectPath?.() ?? join((await projectLocation(db)).path, title);
          const project = await startFirstProject(db, path);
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
    const body = await c.req.json<{ step?: string; starterNames?: unknown; work?: unknown }>().catch(() => null);
    const step = body?.step;
    if (step !== 'name' && step !== 'work' && step !== 'team' && step !== 'dismiss-team') return c.json({ error: 'Unknown setup step.' }, 400);
    const chief = db.admin();
    if (!chief) return c.json(await firstRunState(db));
    const dm = (await db.conversationsForAgent(chief.id)).find((item) => item.kind === 'direct');
    if (!dm) return c.json(await firstRunState(db));
    // A repeated or stale answer changes nothing; the step is checked again when the answer is saved.
    const waiting = await db.getSetting('guided_setup_step');
    if (step === 'name') {
      const introduction = await db.sql.tx(async () => {
        if (await db.getSetting('guided_setup_step', true) !== 'name') return;
        const reply = await db.insertMessage({ conversationId: dm.id, sender: 'user', text: FIRST_CHAT_NAME_SKIP_REPLY });
        const prompt = await db.insertMessage({ conversationId: dm.id, agentId: chief.id, sender: 'agent', text: firstChatWorkPrompt() });
        await db.setSetting('guided_setup_step', 'work');
        return { reply, prompt };
      });
      if (introduction) {
        bus.emit({ type: 'message.created', message: introduction.reply });
        bus.emit({ type: 'message.created', message: introduction.prompt, typingMs: FIRST_CHAT_REPLY_TYPING_MS });
        bus.emit({ type: 'setup.changed' });
      }
    } else if (step === 'work') {
      if (waiting !== 'work') return c.json(await firstRunState(db));
      const choices = workChoices(body?.work);
      if (!choices) return c.json({ error: 'Choose what you mostly work on.' }, 400);
      await resolveWork(db, bus, chief, dm.id, choices, firstChatWorkReply(choices));
    } else {
      if (waiting !== 'team') return c.json(await firstRunState(db));
      const names = step === 'team' ? firstChatStarterSelection(body?.starterNames, await offeredNames(db, dm.id)) : [];
      if (!names || (step === 'team' && !names.length)) return c.json({ error: 'Select at least one suggested agent.' }, 400);
      const resolved = await resolveTeamOffer(db, bus, chief, dm.id, names, firstChatTeamReply(names.length), providerReady, true);
      if (resolved && 'error' in resolved) return c.json({ error: resolved.error }, 409);
    }
    return c.json(await firstRunState(db));
  });
  app.post('/api/setup/starter-agent', async (c) => {
    const body = await c.req.json<{ name?: unknown }>().catch(() => null);
    const chief = db.admin();
    const dm = chief && (await db.conversationsForAgent(chief.id)).find((item) => item.kind === 'direct');
    const names = firstChatStarterSelection([body?.name], dm ? await offeredNames(db, dm.id) : []);
    if (!names) return c.json({ error: 'Choose a suggested agent.' }, 400);
    const { leftOut } = await splitAvailable(names, providerReady);
    if (leftOut.length) return c.json({ error: CONNECT_CODEX }, 409);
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

type ProviderReady = (engine: AgentEngine) => Promise<boolean>;

const CONNECT_CODEX = 'Connect Codex first.';

/** Reads the providers' status (cached for a minute) and says whether `engine` is signed in and ready. */
async function isProviderReady(engine: AgentEngine): Promise<boolean> {
  try {
    return (await setupProviders())[engine]?.state === 'ready';
  } catch {
    return false;
  }
}

/** The work card's picks: known options, at least one, and "I'll decide later" only on its own. */
function workChoices(value: unknown): WorkChoice[] | null {
  if (!Array.isArray(value) || !value.length) return null;
  const ids = WORK_OPTIONS.map(({ id }) => id);
  if (!value.every((choice) => ids.includes(choice))) return null;
  if (value.includes('later') && value.length > 1) return null;
  return ids.filter((id) => value.includes(id));
}

/** The agents the Manager's last team offer in its DM showed (that are still in the starter pool). */
export async function offeredNames(db: Db, dmId: string): Promise<string[]> {
  const offer = (await db.listMessages(dmId)).reverse().find((m) => m.sender === 'agent' && firstChatRoster(m.text)?.suggested);
  const shown = offer ? firstChatRoster(offer.text)!.agents.map(({ name }) => name) : [];
  return STARTER_AGENTS.map(({ agent }) => agent.name).filter((name) => shown.some((n) => sameAgentName(n, name)));
}

/** Splits `names` into the agents that can be made now and those whose provider isn't connected. */
async function splitAvailable(names: string[], ready: ProviderReady) {
  const available: string[] = [];
  const leftOut: string[] = [];
  for (const name of names) {
    const needs = STARTER_AGENTS.find(({ agent }) => agent.name === name)?.agent.needsEngine;
    (!needs || await ready(needs) ? available : leftOut).push(name);
  }
  return { available, leftOut };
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

/** Answers the work question: posts the user's `said`, then the team offer for the picks, or the closing message for
 *  "I'll decide later". Returns the user's message, or undefined when the question is no longer waiting. */
async function resolveWork(db: Db, bus: EventBus, chief: Agent, dmId: string, choices: WorkChoice[], said: string) {
  const team = workTeam(choices);
  const resolved = await db.sql.tx(async () => {
    if (await db.getSetting('guided_setup_step', true) !== 'work') return;
    const reply = await db.insertMessage({ conversationId: dmId, sender: 'user', text: said });
    const texts = team.length ? [firstChatTeamOffer(team)] : firstChatClosing(false, []);
    const prompts = await insertAgentMessages(db, chief, dmId, texts);
    await db.setSetting('guided_setup_step', team.length ? 'team' : 'done');
    return { reply, prompts };
  });
  if (!resolved) return;
  bus.emit({ type: 'message.created', message: resolved.reply });
  emitTyped(bus, resolved.prompts);
  bus.emit({ type: 'setup.changed' });
  return resolved.reply;
}

/** A typed work answer ("slides and videos", "later") in the Manager chat while the work question waits. */
export async function postFirstChatWork(db: Db, bus: EventBus, conversationId: string, chief: Agent, text: string) {
  const choices = setupWorkAnswer(text);
  if (!choices || await db.getSetting('guided_setup_step') !== 'work') return;
  return resolveWork(db, bus, chief, conversationId, choices, text);
}

/** Answers the team offer: adds `names` (none: skipped), posts the user's `said` and the closing message. Agents whose
 *  provider isn't connected are refused (`strict`, the card) or left out and named in the closing message (typed).
 *  Returns the user's message, an error, or undefined when the offer is no longer waiting. */
async function resolveTeamOffer(db: Db, bus: EventBus, chief: Agent, dmId: string, names: string[], said: string, ready: ProviderReady, strict: boolean) {
  const { available: added, leftOut } = await splitAvailable(names, ready);
  if (strict && leftOut.length) return { error: CONNECT_CODEX };
  const resolved = await db.sql.tx(async () => {
    if (await db.getSetting('guided_setup_step', true) !== 'team') return;
    const main = added.length ? await addTeamToWorkspace(db, chief, added, await starterWorkspace(db)) : null;
    const reply = await db.insertMessage({ conversationId: dmId, sender: 'user', text: said });
    const prompts = await insertAgentMessages(db, chief, dmId, firstChatClosing(added.length > 0, leftOut));
    await db.setSetting('guided_setup_step', 'done');
    return { main, reply, prompts };
  });
  if (!resolved) return;
  if (resolved.main) bus.emit({ type: 'conversation.changed', conversation: resolved.main });
  if (added.length) bus.emit({ type: 'agents.changed' });
  bus.emit({ type: 'message.created', message: resolved.reply });
  emitTyped(bus, resolved.prompts);
  bus.emit({ type: 'setup.changed' });
  return resolved.reply;
}

async function insertAgentMessages(db: Db, chief: Agent, dmId: string, texts: string[]) {
  const messages = [];
  for (const text of texts) messages.push(await db.insertMessage({ conversationId: dmId, agentId: chief.id, sender: 'agent', text }));
  return messages;
}

/** The Manager's replies, each after its own typing: the next one is announced once the one before has shown. */
function emitTyped(bus: EventBus, messages: Message[]) {
  messages.forEach((message, i) => {
    const send = () => bus.emit({ type: 'message.created', message, typingMs: FIRST_CHAT_REPLY_TYPING_MS });
    if (i === 0) send(); else setTimeout(send, i * FIRST_CHAT_REPLY_TYPING_MS).unref?.();
  });
}

/** A typed "add all", a list of offered names or "skip" in the Manager chat while the team offer waits. Agents whose
 *  provider isn't connected are left out. */
export async function postFirstChatTeam(db: Db, bus: EventBus, conversationId: string, chief: Agent, text: string, ready: ProviderReady = isProviderReady) {
  if (await db.getSetting('guided_setup_step') !== 'team') return;
  const offered = await offeredNames(db, conversationId);
  const names = offered.length ? setupTeamAnswer(text, offered) : undefined;
  if (!names) return;
  const resolved = await resolveTeamOffer(db, bus, chief, conversationId, names, text, ready, false);
  return resolved && !('error' in resolved) ? resolved : undefined;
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
    const reply = await db.insertMessage({ conversationId, agentId, sender: 'agent', text: firstChatWorkPrompt(displayName) });
    await db.setSetting('guided_setup_step', 'work');
    return { message, reply };
  });
}
