import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { splitAttachments, type MessageBlock, type MindSummary } from 'shared';
import {
  defaultMindsCli, listMinds, mindCognition, mindEquipped, mindRepliesAfter, mindsFailure, mindsHistory, mindsHtmlToMarkdown, mindsJson,
  MindsError, newestFingerprint, type MindsCli, type MindsRow,
} from './minds.ts';
import { buildMindsIntro } from './prompt.ts';
import type { RunTurnInput, RunTurnResult } from './runner.ts';

/** A Minds session is stored as `minds:<alias>|<fingerprint>`: the Minds conversation, and the newest message the app has
 *  already taken from it (so a reply that arrives later is picked up once). */
export const MINDS_PREFIX = 'minds:';

export function parseMindsSession(id: string | null | undefined): { alias: string; after: string | null } | null {
  if (!id?.startsWith(MINDS_PREFIX)) return null;
  const [alias, after] = id.slice(MINDS_PREFIX.length).split('|');
  return alias ? { alias, after: after || null } : null;
}
export const mindsSessionId = (alias: string, after: string | null) => `${MINDS_PREFIX}${alias}|${after ?? ''}`;

/** A new alias for a Minds conversation: lowercase a-z 0-9 _ -, at most 64 characters (the API's rules). The random end
 *  means a cleared chat, or a switch to another Mind, starts a new conversation instead of reusing the old one. */
export function newMindsAlias(agentSlug: string, conversationId: string | undefined, rand = randomBytes(3).toString('hex')): string {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  const slug = clean(agentSlug).slice(0, 24) || 'agent';
  const conv = clean(conversationId ?? '').replace(/-/g, '').slice(0, 8) || 'dm';
  return `as-${slug}-${conv}-${rand}`.slice(0, 64);
}

/** The API takes up to 10 MB per attachment. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf' };
const EXT: Record<string, string> = Object.fromEntries(Object.entries(MIME).map(([e, m]) => [m, e]));

/** The pasted images of a prompt, as inline attachments. Missing files are dropped; files over the limit are named in `skipped`. */
export function outboundAttachments(text: string): { attachments: Record<string, string>[]; skipped: string[] } {
  const attachments: Record<string, string>[] = [];
  const skipped: string[] = [];
  for (const path of splitAttachments(text).images) {
    if (!existsSync(path)) continue;
    if (statSync(path).size > MAX_ATTACHMENT_BYTES) { skipped.push(basename(path)); continue; }
    const extension = extname(path).slice(1).toLowerCase();
    attachments.push({ fileName: basename(path), mimeType: MIME[extension] ?? 'application/octet-stream', extension, content: readFileSync(path).toString('base64') });
  }
  return { attachments, skipped };
}

/** Saves the files attached to a Mind's reply under `dir` and returns lines for the message text: an absolute path, which
 *  the chat shows as an image or a file card, or the file's URL. */
export function saveInboundAttachments(rows: MindsRow[], dir: string): string[] {
  const lines: string[] = [];
  for (const a of rows.flatMap((r) => r.attachments)) {
    const body = typeof a.artifact === 'string' ? a.artifact : typeof a.content === 'string' ? a.content : null;
    const mime = typeof a.mimeType === 'string' ? a.mimeType : '';
    const ext = (typeof a.extension === 'string' && a.extension.replace(/[^a-z0-9]/gi, '')) || EXT[mime] || 'bin';
    if (body) {
      const name = (typeof a.slug === 'string' && a.slug.replace(/[^\w.-]+/g, '_').slice(0, 60))
        || (typeof a.fileName === 'string' && basename(a.fileName, extname(a.fileName)).replace(/[^\w.-]+/g, '_').slice(0, 60))
        || 'file';
      mkdirSync(dir, { recursive: true });
      const path = join(dir, `${name}-${randomUUID().slice(0, 8)}.${ext}`);
      writeFileSync(path, Buffer.from(body, 'base64'));
      lines.push(path);
    } else if (typeof a.url === 'string') {
      lines.push(a.url);
    }
  }
  return lines;
}

/** Mind replies as one message: the texts (HTML turned into markdown), then the paths of any files. */
export function replyText(rows: MindsRow[], filesDir: string): string {
  const texts = rows.map((r) => mindsHtmlToMarkdown(r.messageText)).filter(Boolean);
  const files = saveInboundAttachments(rows, filesDir);
  return [...texts, ...(files.length ? [files.join('\n')] : [])].join('\n\n');
}

/** Which Minds are on the account, cached for a minute (a turn checks its Mind is still there and turned on). */
let mindsCache: { at: number; list: MindSummary[] } | null = null;
export async function cachedMinds(cli: MindsCli, fresh = false): Promise<MindSummary[]> {
  if (!fresh && mindsCache && Date.now() - mindsCache.at < 60_000) return mindsCache.list;
  const list = await listMinds(cli);
  mindsCache = { at: Date.now(), list };
  return list;
}
export const forgetMindsCache = () => { mindsCache = null; };

export interface MindsDeps { cli: MindsCli; waitMs: number }
const defaultDeps: MindsDeps = { cli: defaultMindsCli, waitMs: 180_000 };

/** One turn with a Mind: send the prompt to its Minds conversation (made on the first turn), wait for the reply, and take
 *  every Mind message that arrived after the send. No tools, no token counts, no dollar cost (Minds bill cognition). */
export async function runMindsTurn(input: RunTurnInput, deps: Partial<MindsDeps> = {}): Promise<RunTurnResult> {
  const { cli, waitMs } = { ...defaultDeps, ...deps };
  const { agent } = input;
  const filesDir = join(input.uploadsDir ?? join(tmpdir(), 'agent-slack-uploads'), 'minds');
  const fail = (error: string, sessionId: string | null = input.sessionId, extra: Partial<RunTurnResult> = {}): RunTurnResult =>
    ({ text: '', blocks: [], sessionId, costUsd: null, error, ...extra });

  if (!agent.mindId) return fail(`${agent.name} isn't linked to a Mind yet. Pick one in its settings.`);
  let mind: MindSummary | undefined;
  try {
    mind = (await cachedMinds(cli)).find((m) => m.mindId === agent.mindId);
    if (!mind) mind = (await cachedMinds(cli, true)).find((m) => m.mindId === agent.mindId);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
  if (!mind) return fail(`The Mind linked to ${agent.name} is no longer on your HelloMinds account. Pick another in its settings.`);
  if (!mind.isEnabled) return fail(`${mind.name} is turned off on HelloMinds. Turn it on there (or \`minds mind enable\`), then try again.`);
  // Refresh what the PM is told this Mind can do (its skills and apps); not waited for.
  void Promise.all([mindEquipped(cli, mind.mindId, 'skills'), mindEquipped(cli, mind.mindId, 'apps')]).catch(() => {});

  const stored = parseMindsSession(input.sessionId);
  let alias = stored?.alias ?? null;
  let before: string | null = stored?.after ?? null;
  let text = input.prompt;
  let tmp: string | null = null;
  try {
    if (!alias) {
      alias = newMindsAlias(agent.slug, input.conversationId);
      await mindsJson(cli, ['chat', 'create', '--mind', mind.mindId, '--alias', alias], { timeoutMs: 30_000, signal: input.signal });
      text = `${buildMindsIntro(agent, input.userName)}\n\n${input.prompt}`;
    } else {
      // The newest message now, so this turn's reply is told apart from older ones (a late reply is posted separately).
      before = newestFingerprint(await mindsHistory(cli, alias, 1, input.signal), before);
    }
    const sessionId = () => mindsSessionId(alias!, before);

    const { attachments, skipped } = outboundAttachments(text);
    const args = ['send', alias, '-', '--wait', '--timeout', String(waitMs)];
    if (attachments.length) {
      tmp = join(tmpdir(), `minds-attach-${randomUUID()}.json`);
      writeFileSync(tmp, JSON.stringify(attachments));
      args.push('--attachments', tmp);
    }
    if (skipped.length) text += `\n\n(${skipped.join(', ')} ${skipped.length === 1 ? 'was' : 'were'} not attached: over 10 MB.)`;
    const sent = await cli(args, { stdin: text, signal: input.signal, timeoutMs: waitMs + 30_000 });
    if (input.signal?.aborted) return fail('stopped', sessionId());
    const timedOut = sent.exitCode !== 0 && sent.json?.error === 'timeout';
    if (sent.exitCode !== 0 && !timedOut) {
      const err = mindsFailure(sent);
      return fail(err.message, sessionId(), { sessionNotFound: !!stored && err.status === 404 });
    }

    const rows = await mindsHistory(cli, alias, 20, input.signal);
    let replies = mindRepliesAfter(rows, before);
    // The CLI saw a reply that history doesn't have yet: use it as it came.
    const direct = sent.json?.reply as Record<string, unknown> | undefined;
    if (!replies.length && direct && typeof direct.messageText === 'string') {
      replies = [{ fingerprint: typeof direct.fingerprint === 'string' ? direct.fingerprint : '', senderType: 0, messageText: direct.messageText, attachments: Array.isArray(direct.attachments) ? (direct.attachments as Record<string, unknown>[]) : [] }];
    }
    if (!replies.length) {
      if (!timedOut) return fail(`${mind.name} sent no reply.`, sessionId());
      const cognition = await mindCognition(cli, mind.mindId).catch(() => null);
      return fail(cognition !== null && cognition <= 0
        ? `${mind.name} is out of cognition, so it can't reply. Top it up on HelloMinds.`
        : `${mind.name} didn't reply within ${Math.round(waitMs / 60_000)} minutes. If it answers later, the reply will show up here.`, sessionId());
    }
    before = newestFingerprint(replies, before);
    const reply = replyText(replies, filesDir);
    if (skipped.length) {
      // Say it in the chat too, not only to the Mind.
      const note = `_(${skipped.join(', ')} ${skipped.length === 1 ? 'was' : 'were'} not sent to ${mind.name}: over 10 MB.)_`;
      const blocks: MessageBlock[] = [{ type: 'text', text: `${reply}\n\n${note}` }];
      blocks.forEach((block) => input.onEvent({ type: 'block', block }));
      return { text: `${reply}\n\n${note}`, blocks, sessionId: sessionId(), costUsd: null, error: null };
    }
    const block: MessageBlock = { type: 'text', text: reply };
    input.onEvent({ type: 'block', block });
    return { text: reply, blocks: [block], sessionId: sessionId(), costUsd: null, error: null };
  } catch (e) {
    if (input.signal?.aborted) return fail('stopped', alias ? mindsSessionId(alias, before) : input.sessionId);
    const err = e instanceof MindsError ? e : null;
    return fail(e instanceof Error ? e.message : String(e), alias ? mindsSessionId(alias, before) : input.sessionId, { sessionNotFound: !!stored && err?.status === 404 });
  } finally {
    if (tmp) rmSync(tmp, { force: true });
  }
}

/** Mind messages that arrived after the app last looked (a reply after the wait timed out, or a second message), as
 *  message texts, plus the session id to store. Null when there is nothing new. */
export async function lateMindReplies(sessionId: string | null, filesDir: string, cli: MindsCli = defaultMindsCli): Promise<{ texts: string[]; sessionId: string } | null> {
  const s = parseMindsSession(sessionId);
  if (!s) return null;
  const rows = await mindsHistory(cli, s.alias, 50);
  const replies = mindRepliesAfter(rows, s.after);
  if (!replies.length) return null;
  const texts = replies.map((r) => replyText([r], filesDir)).filter(Boolean);
  return { texts, sessionId: mindsSessionId(s.alias, newestFingerprint(replies, s.after)) };
}
