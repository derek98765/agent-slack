import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConversationWithMembers, HqChannels } from 'shared';
import { slugify } from './agents.ts';
import { ChannelError } from './channels.ts';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';

/** Channels with no project ("HQ channels", stage 48). None are made since stage 56; the ones there are stay until the
 *  user confirms deleting them in the app (`remove`). Nothing here runs on start or in a migration. `keepDeleted`, after
 *  a laptop sync, only repeats a deletion the user already confirmed. */

type Row = Record<string, unknown>;
/** Everything the database holds about one channel, by table. */
interface ChannelData { id: string; title: string; members: { id: string; name: string }[]; conversation: Row; tables: Record<string, Row[]> }

/** Channels the user deleted, with the messages they had then, in `<data>/deleted-channels.json`. It stays on this laptop,
 *  outside the synced data, so it still holds when the other laptop's data replaces this one's. */
interface Deleted { channels: Record<string, { title: string; deletedAt: string; backup: string; messageIds: string[]; stamps?: Record<string, string> }> }

/** What a message said when it was backed up: its text, blocks and reaction. An edit or a reaction changes it. */
const stampOf = (m: Row) => createHash('sha1').update(`${String(m.text)}\0${String(m.blocks)}\0${String(m.reaction ?? '')}`).digest('hex');

export interface HqDeps {
  db: Db;
  bus: EventBus;
  dataDir: string;
  now?: () => Date;
}

const deletedFile = (dataDir: string) => join(dataDir, 'deleted-channels.json');

function readDeleted(dataDir: string): Deleted {
  try {
    const v = JSON.parse(readFileSync(deletedFile(dataDir), 'utf8')) as Partial<Deleted>;
    return { channels: v.channels && typeof v.channels === 'object' ? v.channels : {} };
  } catch { return { channels: {} }; }
}

/** Where the next backup goes: `<data>/backups/hq-channels-<day>`, then -2, -3… Never an existing folder. */
export function nextBackupDir(dataDir: string, now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const base = join(dataDir, 'backups', `hq-channels-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`);
  let dir = base;
  for (let n = 2; existsSync(dir); n++) dir = `${base}-${n}`;
  return dir;
}

export async function listHqChannels({ db, dataDir, now }: HqDeps): Promise<HqChannels> {
  const counts = new Map((await db.sql.many<{ id: string; n: number }>('SELECT conversation_id AS id, COUNT(*) AS n FROM messages GROUP BY conversation_id')).map((r) => [r.id, r.n]));
  return {
    channels: (await db.channelsWithoutProject()).map((c) => ({ id: c.id, title: c.title, messages: counts.get(c.id) ?? 0, starred: c.starred, archived: !!c.archivedAt })),
    backupDir: nextBackupDir(dataDir, now?.()),
  };
}

/** Every row about the channel: the tables are looked up, so one added later is backed up too. */
async function collect(db: Db, channel: ConversationWithMembers): Promise<ChannelData> {
  const tables = (await db.sql.many<{ t: string }>(`SELECT table_name AS t FROM information_schema.columns
    WHERE table_schema = current_schema() AND column_name = 'conversation_id' ORDER BY table_name`)).map((r) => r.t);
  const rows: Record<string, Row[]> = {};
  for (const table of tables) {
    const order = table === 'messages' ? ' ORDER BY seq' : '';
    rows[table] = (await db.sql.many<Row>(`SELECT * FROM ${table} WHERE conversation_id = $1${order}`, [channel.id])).map(({ tsv: _search, ...row }) => row);
  }
  return {
    id: channel.id, title: channel.title, members: channel.members.map((m) => ({ id: m.id, name: m.name })),
    conversation: (await db.sql.one<Row>('SELECT * FROM conversations WHERE id = $1', [channel.id]))!, tables: rows,
  };
}

const messagesOf = (d: ChannelData) => d.tables.messages ?? [];

/** The channel as a page to read: who was in it, its summary and every message. */
function transcript(d: ChannelData, nameOf: (agentId: string) => string): string {
  const summary = d.tables.conversation_summaries?.[0]?.text;
  return [
    `# #${d.title}`, '',
    `- Created: ${String(d.conversation.created_at)}`,
    ...(d.conversation.archived_at ? [`- Archived: ${String(d.conversation.archived_at)}`] : []),
    `- Members: ${d.members.map((m) => m.name).join(', ') || 'none'}`,
    `- Messages: ${messagesOf(d).length}`, '',
    ...(summary ? ['## Summary', '', String(summary), ''] : []),
    '## Messages', '',
    ...messagesOf(d).flatMap((m) => [
      `### ${m.sender === 'user' ? 'You' : m.sender === 'system' ? 'App' : nameOf(String(m.agent_id ?? ''))} · ${String(m.created_at)}`, '', String(m.text), '',
    ]),
  ].join('\n');
}

/** Writes the backup into a folder of its own and reads it back. Throws (and leaves nothing behind) unless every channel
 *  and message is in it. Returns the folder. */
function writeBackup({ db, dataDir, now }: HqDeps, data: ChannelData[]): string {
  const dir = nextBackupDir(dataDir, now?.());
  const partial = `${dir}.partial`;
  try {
    rmSync(partial, { recursive: true, force: true });
    mkdirSync(partial, { recursive: true });
    const nameOf = (id: string) => db.getAgent(id)?.name ?? 'A removed agent';
    const pages = data.map((d, i) => ({ d, file: `${i + 1}-${slugify(d.title) || 'channel'}.md` }));
    for (const { d, file } of pages) writeFileSync(join(partial, file), transcript(d, nameOf));
    const json = JSON.stringify({ channels: data }, null, 2);
    writeFileSync(join(partial, 'data.json'), json);
    // Images pasted in these channels. The originals stay in uploads too; the copies make the backup complete on its own.
    const uploads = [...new Set(json.match(/[\w-]+\.(?:png|jpe?g|gif|webp)/gi) ?? [])].filter((f) => existsSync(join(dataDir, 'uploads', f)));
    if (uploads.length) mkdirSync(join(partial, 'uploads'));
    for (const f of uploads) copyFileSync(join(dataDir, 'uploads', f), join(partial, 'uploads', f));
    writeFileSync(join(partial, 'README.md'), [
      '# Channels with no project', '',
      `Saved by Agent Slack on ${(now?.() ?? new Date()).toISOString()}, before they were deleted from the app.`, '',
      ...pages.map(({ d, file }) => `- [#${d.title}](${file}): ${messagesOf(d).length} message${messagesOf(d).length === 1 ? '' : 's'}`), '',
      '`data.json` holds every database row of these channels: members, messages, summaries, costs and the rest.',
      ...(uploads.length ? ['`uploads` holds the images pasted in them.'] : []),
      "Files the agents made in a channel's own folder are not deleted: they stay in the app's data, in `scratch/<channel id>`.", '',
    ].join('\n'));

    const back = JSON.parse(readFileSync(join(partial, 'data.json'), 'utf8')) as { channels: ChannelData[] };
    for (const { d, file } of pages) {
      const saved = back.channels.find((c) => c.id === d.id);
      const complete = saved && messagesOf(saved).map((m) => m.id).join() === messagesOf(d).map((m) => m.id).join()
        && readFileSync(join(partial, file), 'utf8') === transcript(d, nameOf);
      if (!complete) throw new Error(`#${d.title} is not complete in the backup`);
    }
    renameSync(partial, dir);
    return dir;
  } catch (e) {
    try { rmSync(partial, { recursive: true, force: true }); } catch { /* nothing more to clean */ }
    throw new ChannelError(`The backup could not be saved, so nothing was deleted: ${e instanceof Error ? e.message : String(e)}`, 409);
  }
}

/** The channel and everything about it. A card that pointed at it (a project's) stays, without the link. */
async function deleteRows(db: Db, id: string): Promise<string[]> {
  const items = (await db.sql.many<{ id: string }>('DELETE FROM activity WHERE conversation_id = $1 RETURNING id', [id])).map((r) => r.id);
  await db.sql.run('DELETE FROM conversation_reads WHERE conversation_id = $1', [id]);
  await db.sql.run('UPDATE tasks SET conversation_id = NULL WHERE conversation_id = $1', [id]);
  await db.deleteConversation(id);
  return items;
}

const messageIds = async (db: Db, id: string) => (await db.sql.many<{ id: string }>('SELECT id FROM messages WHERE conversation_id = $1 ORDER BY seq', [id])).map((r) => r.id);

/** Deletes the channels the user confirmed, after a backup that was checked. `confirmed` is what the question showed: a
 *  channel that has changed since (a new message, a project) is refused, and then nothing is deleted. */
export async function removeHqChannels(d: HqDeps & { busy: (conversationId: string) => boolean }, confirmed: { id: string; messages: number }[]): Promise<{ deleted: string[]; backup: string }> {
  const { db, bus, dataDir } = d;
  if (!confirmed.length) throw new ChannelError('say which channels to delete');
  const now = new Map((await db.channelsWithoutProject()).map((c) => [c.id, c]));
  const data: ChannelData[] = [];
  for (const { id, messages } of new Map(confirmed.map((c) => [c.id, c])).values()) {
    const channel = now.get(id);
    if (!channel) throw new ChannelError('One of these channels is gone or is in a project now. Nothing was deleted.', 409);
    if (d.busy(id)) throw new ChannelError(`Agents are still working in #${channel.title}. Wait for them, or press Stop there. Nothing was deleted.`, 409);
    const rows = await collect(db, channel);
    if (messagesOf(rows).length !== messages) throw new ChannelError(`#${channel.title} has changed since you were asked. Nothing was deleted.`, 409);
    data.push(rows);
  }
  const backup = writeBackup(d, data);
  // The note of what was deleted is written first, so a failure there deletes nothing; if the delete fails it is undone.
  const before = (() => { try { return readFileSync(deletedFile(dataDir)); } catch { return null; } })();
  const deleted = readDeleted(dataDir);
  for (const c of data) deleted.channels[c.id] = { title: c.title, deletedAt: (d.now?.() ?? new Date()).toISOString(), backup, messageIds: messagesOf(c).map((m) => String(m.id)), stamps: Object.fromEntries(messagesOf(c).map((m) => [String(m.id), stampOf(m)])) };
  try {
    writeFileSync(deletedFile(dataDir), `${JSON.stringify(deleted, null, 2)}\n`);
  } catch (e) {
    throw new ChannelError(`The list of deleted channels could not be saved, so nothing was deleted: ${e instanceof Error ? e.message : String(e)}`, 409);
  }
  let items: string[];
  try {
    items = await db.sql.tx(async () => {
      const out: string[] = [];
      for (const c of data) {
        if (d.busy(c.id) || (await messageIds(db, c.id)).join() !== messagesOf(c).map((m) => m.id).join()) {
          throw new ChannelError(`#${c.title} got a new message during the backup. Nothing was deleted.`, 409);
        }
        out.push(...await deleteRows(db, c.id));
      }
      return out;
    });
  } catch (e) {
    try { if (before) writeFileSync(deletedFile(dataDir), before); else rmSync(deletedFile(dataDir), { force: true }); } catch { /* the note stays; it only repeats a deletion */ }
    throw e;
  }
  for (const c of data) bus.emit({ type: 'conversation.deleted', conversationId: c.id });
  if (items.length) bus.emit({ type: 'activity.deleted', ids: items });
  return { deleted: data.map((c) => c.id), backup };
}

/** After the other laptop's data replaced this one's: a channel deleted here may be back. It goes again, unless it holds
 *  a message the backup doesn't have, or one changed since (edited, reacted to): then it stays, and the app asks again. Returns the titles deleted. */
export async function keepDeleted({ db, dataDir }: Pick<HqDeps, 'db' | 'dataDir'>): Promise<string[]> {
  const { channels } = readDeleted(dataDir);
  const out: string[] = [];
  for (const c of await db.channelsWithoutProject()) {
    const known = channels[c.id];
    if (!known) continue;
    const gone = await db.sql.tx(async () => {
      const saved = new Set(known.messageIds);
      const rows = await db.sql.many<Row>('SELECT id, text, blocks, reaction FROM messages WHERE conversation_id = $1 ORDER BY seq', [c.id]);
      // A new message, or one edited or reacted to since the backup, keeps the channel.
      if (rows.some((m) => !saved.has(String(m.id)) || (known.stamps && known.stamps[String(m.id)] !== stampOf(m)))) return false;
      await deleteRows(db, c.id);
      return true;
    });
    if (gone) out.push(c.title);
  }
  return out;
}
