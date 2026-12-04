import { adminBlocker, ENGINES, PM_ID, type Agent } from 'shared';
import { slugify } from './agents.ts';
import { createPm, ensureDm } from './seed.ts';
import { TaskStore } from './tasks.ts';
import { ChannelError } from './channels.ts';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';

/** Makes sure one agent holds the admin badge (stage 39), has its DM, and is in every channel. With no valid holder
 *  (the first start after stage 39, a fresh install, or the holder's file is gone), the badge goes to the built-in PM,
 *  which moves from Haiku to the Auto model (stage 40; it plans on Opus): it now also sets up the app. Run on every
 *  boot, after the seed. */
export async function ensureAdmin(db: Db): Promise<Agent> {
  await db.loadAdmin();
  let admin = db.admin();
  if (!admin || adminBlocker(admin)) {
    let pm = db.getAgent(PM_ID) ?? createPm(db);
    if (!ENGINES[pm.engine].assistant) pm = db.updateAgent(pm.id, { engine: 'claude', model: null })!;
    if (pm.engine === 'claude' && pm.model === 'haiku') pm = db.updateAgent(pm.id, { model: null })!;
    if (pm.status === 'vacation') pm = db.updateAgent(pm.id, { status: 'working' })!;
    // A holder that can't be admin any more (an engine switch by hand) hands the badge to the PM properly.
    if (admin && admin.id !== pm.id) for (const c of await db.listConversations()) if (c.kind === 'group') await db.removeMember(c.id, admin.id);
    await db.setSetting('admin_id', pm.id);
    await db.loadAdmin();
    admin = db.admin()!;
  }
  await ensureDm(db, admin);
  await joinEveryChannel(db, admin.id);
  return admin;
}

/** The admin is a member of every channel. */
async function joinEveryChannel(db: Db, adminId: string): Promise<void> {
  for (const c of await db.listConversations()) {
    if (c.kind === 'group' && !c.members.some((m) => m.id === adminId)) await db.addMember(c.id, adminId);
  }
}

/** Moves the badge (right-click an agent → Set as admin). The old admin leaves every channel (its messages stay) and the
 *  new one joins every channel as orchestrator. Refused for an agent that can't be admin, or while either is working. */
export async function setAdmin(db: Db, bus: EventBus, agentId: string, isBusy: (agentId: string) => boolean): Promise<Agent> {
  const next = db.getAgent(agentId);
  if (!next) throw new ChannelError('not found', 404);
  const old = db.admin();
  if (old?.id === next.id) return next;
  const blocked = adminBlocker(next);
  if (blocked) throw new ChannelError(blocked);
  for (const a of [old, next]) if (a && isBusy(a.id)) throw new ChannelError(`${a.name} is still working; wait for it to finish or press Stop`, 409);
  await db.setSetting('admin_id', next.id);
  await db.loadAdmin();
  await ensureDm(db, next);
  for (const c of await db.listConversations()) {
    if (c.kind !== 'group') continue;
    if (old) await db.removeMember(c.id, old.id);
    await db.addMember(c.id, next.id);
    if (!c.archivedAt) {
      const message = await db.insertMessage({ conversationId: c.id, sender: 'system', text: `${next.name} is the Chief of Staff now, so it orchestrates this channel${old ? ` instead of ${old.name}` : ''}.` });
      bus.emit({ type: 'message.created', message });
    }
    bus.emit({ type: 'conversation.changed', conversation: (await db.getConversation(c.id))! });
  }
  bus.emit({ type: 'agents.changed' });
  return db.admin()!;
}

/** Once, on the first start after stage 39: every work channel without a card gets one in In progress, on the branch it
 *  already uses (pinned, so renaming the channel later keeps it). Discussions (Discuss mode) stay without a card. */
export async function ensureWorkCards(db: Db): Promise<number> {
  if (await db.getSetting('work_cards_done')) return 0;
  const tasks = new TaskStore(db.sql);
  let n = 0;
  for (const c of await db.listConversations()) {
    if (c.kind !== 'group' || c.isMain || c.taskId || c.mode !== 'work' || c.archivedAt || !c.workspaceId) continue;
    const branch = c.branch ?? `chat/${slugify(c.title)}`;
    if (!c.branch) await db.updateConversation(c.id, { branch });
    await tasks.create(c.workspaceId, { title: c.title, description: '', status: 'in_progress', assignee: null, priority: 'medium', branch, conversationId: c.id });
    n++;
  }
  await db.setSetting('work_cards_done', '1');
  return n;
}
