import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  isProjectPlanningChannel, PREVIEW_PAGES_MAX, previewId, previewOf, stoppedPreview,
  type ConversationWithMembers, type Message, type MessageBlock, type PreviewBlock, type PreviewPage, type PreviewStatus,
} from 'shared';
import { ChannelError } from './channels.ts';
import type { Db } from './db.ts';
import { devCommands, DevServerError, needsInstall, type DevCommand, type DevServers } from './devServers.ts';
import type { EventBus } from './events.ts';
import type { Orchestrator } from './orchestrator.ts';
import { PreviewAllowances, startCommand } from './previewAllow.ts';
import { pageAddress, visiblePages } from './previewPages.ts';
import { lookAtPage, type PageLook } from './previewPicture.ts';
import { resolveStatic, serveFolder, type StaticServer } from './staticServer.ts';
import type { WorkspaceService } from './workspaces.ts';
import { defaultBranch, isGitRepo } from './worktrees.ts';

const exec = promisify(execFile);

export interface PreviewDeps {
  db: Db;
  bus: EventBus;
  workspaces: WorkspaceService;
  devServers: DevServers;
  dataDir: string;
  /** Opens a page and takes its picture (tests pass a fake). */
  look?: (url: string) => Promise<PageLook>;
  /** How long a page may take to answer once its server is up: the first one is often built then. */
  answerMs?: number;
}

/** One preview: what runs for a channel, and what its cards show. */
interface Entry {
  status: PreviewStatus;
  conversationId: string;
  server?: string;
  cwd: string | null;
  /** The port it had last, asked for again. */
  port: number | null;
  files: StaticServer | null;
  /** The files are served although there is a dev server: it doesn't know these pages. */
  beside?: boolean;
  devKey: string | null;
  /** While waiting: what the user is asked to allow, and for which project and server. */
  asked?: { projectId: string; name: string; command: string };
  /** The user said no to the start command: nothing runs until they start it again. */
  declined?: boolean;
  /** Bumped by every start and stop: work of an older one stops where it is. */
  gen: number;
  work: Promise<void>;
}

/** What went wrong, for the user; `detail` is folded under it. */
class PreviewProblem extends Error {
  constructor(message: string, readonly detail: string | null = null) { super(message); }
}
/** The preview was stopped, or started again, while this one was being made ready. */
class Outdated extends Error {}
/** The start command waits for the user to allow it. */
class Waiting extends Error {}

/** What a channel's folder was like when a round of work began. */
interface Before { at: string; head: string | null; dirty: Map<string, number>; touched: Set<string> }

const WHY: Record<DevServerError['kind'], string> = {
  none: "There's no page to open in this project yet.",
  command: "The project couldn't be started on this Mac.",
  exited: 'The project stopped right after it started, so the page can’t open yet.',
  timeout: 'The page took too long to get ready.',
  network: 'Other devices on your network could have opened this page, so it was closed again.',
  install: "Something the project needs couldn't be installed, so the page can't open yet.",
  manager: "Something the project needs couldn't be installed on this Mac.",
  stopped: 'The preview was stopped.',
};

const DETAIL_MAX = 4000;

/** Stage 58: shows a channel's work in the browser. The Manager asks for it with a tool (appTool.ts), or the app adds it
 *  to the message that ends a round in which pages changed. The app runs what is needed, from the channel's own folder:
 *  the project's dev server, or the folder's files when there is none. One per channel (and named configuration), kept
 *  until it is stopped, its channel is archived or the app stops. What it knows is this Mac's own: a file in the data
 *  folder, not the database that two laptops share. */
export class Previews {
  private readonly entries = new Map<string, Entry>();
  /** Cards the Manager asked for, waiting for the message they go under. */
  private readonly pending = new Map<string, PreviewBlock>();
  private readonly rounds = new Map<string, Promise<Before>>();
  private readonly finishing = new Map<string, Promise<void>>();
  private readonly dir: string;
  private readonly look: (url: string) => Promise<PageLook>;
  /** The start commands the user allowed: this laptop's own, like everything here. */
  private readonly allowances: PreviewAllowances;

  constructor(private readonly d: PreviewDeps) {
    this.dir = join(d.dataDir, 'previews');
    this.allowances = new PreviewAllowances(this.dir);
    this.look = d.look ?? lookAtPage;
    this.load();
    d.devServers.onExit((key) => {
      for (const e of this.entries.values()) if (e.devKey === key) { e.devKey = null; if (e.status.state === 'running') this.set(e, { state: 'stopped' }); }
    });
  }

  // ---- what is known

  status(id: string): PreviewStatus { return this.entries.get(id)?.status ?? stoppedPreview(id); }

  private load(): void {
    try {
      const saved = JSON.parse(readFileSync(join(this.dir, 'previews.json'), 'utf8')) as { conversationId: string; server?: string; port: number | null; status: PreviewStatus }[];
      for (const s of saved) {
        // Nothing the app started outlives it.
        const status: PreviewStatus = { ...s.status, installing: undefined, command: undefined, changed: undefined, state: s.status.state === 'failed' ? 'failed' : 'stopped' };
        this.entries.set(status.id, { status, conversationId: s.conversationId, server: s.server, port: s.port, cwd: null, files: null, devKey: null, gen: 0, work: Promise.resolve() });
      }
    } catch { /* none yet */ }
  }

  private save(): void {
    try {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(join(this.dir, 'previews.json'), JSON.stringify([...this.entries.values()].map((e) => ({ conversationId: e.conversationId, server: e.server, port: e.port, status: e.status }))));
    } catch (err) { console.error('previews:', err); }
  }

  private set(e: Entry, patch: Partial<PreviewStatus>): void {
    e.status = { ...e.status, ...patch };
    this.save();
    this.d.bus.emit({ type: 'preview.changed', preview: e.status });
  }

  private pictureFile(id: string, path: string): string {
    return join(this.dir, `${createHash('sha1').update(`${id}\n${path}`).digest('hex')}.jpg`);
  }

  /** The picture of a page, or null. */
  picture(id: string, path: string): Buffer | null {
    if (!this.entries.get(id)?.status.pages[path]?.picture) return null;
    try { return readFileSync(this.pictureFile(id, path)); } catch { return null; }
  }

  // ---- starting and stopping

  private channelOf(conv: ConversationWithMembers | null): ConversationWithMembers {
    if (!conv || conv.kind !== 'group') throw new ChannelError('not found', 404);
    if (isProjectPlanningChannel(conv) || !conv.workspaceId) throw new ChannelError(`#${conv.title} has no work of its own to show: previews are for work channels.`);
    if (conv.archivedAt) throw new ChannelError(`#${conv.title} is archived, so its preview can't be opened.`, 409);
    return conv;
  }

  /** The Manager's request. The card goes under its next message in `showIn`; meanwhile the page is made ready. */
  async offer(conversationId: string, wanted: { name: string; page?: string }[], opts: { server?: string; showIn?: string } = {}): Promise<PreviewBlock & { waitingForUser: boolean }> {
    const conv = this.channelOf(await this.d.db.getConversation(conversationId));
    const cwd = await this.d.workspaces.ensureCwd(conv);
    const servers = devCommands(cwd).filter((c) => !c.url);
    const names = servers.map((c) => c.name);
    if (opts.server && !names.includes(opts.server)) throw new ChannelError(`No server named "${opts.server}" in this project. ${names.length ? `Available: ${names.join(', ')}.` : 'It has none, so leave it out.'}`);
    let pages: PreviewPage[];
    try { pages = wanted.map((p) => ({ name: p.name.trim().slice(0, 80), path: pageAddress(p.page, cwd) })); }
    catch (e) { throw new ChannelError(e instanceof Error ? e.message : String(e)); }
    const block = this.block(conv.id, pages, opts.server === names[0] ? undefined : opts.server);
    this.pending.set(opts.showIn ?? conv.id, block);
    void this.start(block);
    // The card will ask the user first, so the Manager doesn't promise a page that is loading.
    const cmd = servers.find((c) => !opts.server || c.name === opts.server);
    const waitingForUser = !!cmd && this.allowances.get(conv.workspaceId!, cmd.name) !== startCommand(cwd, cmd);
    return { ...block, waitingForUser };
  }

  private block(conversationId: string, pages: PreviewPage[], server?: string): PreviewBlock {
    const unique = pages.filter((p, i) => pages.findIndex((x) => x.path === p.path) === i).slice(0, PREVIEW_PAGES_MAX);
    return { type: 'preview', conversationId, pages: unique, ...(server ? { server } : {}) };
  }

  /** Cards waiting for the message about to be stored in a conversation. */
  take(conversationId: string): MessageBlock[] {
    const block = this.pending.get(conversationId);
    this.pending.delete(conversationId);
    return block ? [block] : [];
  }

  /** The card's buttons: they act on what its message shows, whichever laptop it was made on. */
  async startFrom(message: Message | null): Promise<PreviewStatus> {
    const block = message && previewOf(message);
    if (!block) throw new ChannelError('not found', 404);
    this.channelOf(await this.d.db.getConversation(block.conversationId));
    void this.start(block);
    return this.status(previewId(block));
  }

  /** The card's Allow: the user allows the command the card showed (not whatever is there now), then it starts. A command
   *  changed in between asks again. */
  async allowFrom(message: Message | null): Promise<PreviewStatus> {
    const block = message && previewOf(message);
    if (!block) throw new ChannelError('not found', 404);
    this.channelOf(await this.d.db.getConversation(block.conversationId));
    const e = this.entries.get(previewId(block));
    if (!e || e.status.state !== 'waiting' || !e.asked) throw new ChannelError('Nothing is waiting to be allowed here any more.', 409);
    this.allowances.allow(e.asked.projectId, e.asked.name, e.asked.command);
    void this.start(block);
    return this.status(previewId(block));
  }

  /** The card's Don't allow: nothing runs, and the card says why until it is started again. */
  async declineFrom(message: Message | null): Promise<PreviewStatus> {
    const block = message && previewOf(message);
    if (!block) throw new ChannelError('not found', 404);
    const e = this.entries.get(previewId(block));
    if (!e || e.status.state !== 'waiting') throw new ChannelError('Nothing is waiting to be allowed here any more.', 409);
    e.gen += 1;
    e.asked = undefined;
    e.declined = true;
    this.set(e, { state: 'stopped', command: null, changed: undefined, why: "You didn't allow its start command, so nothing was run.", detail: null });
    return e.status;
  }

  async stopFrom(message: Message | null): Promise<PreviewStatus> {
    const block = message && previewOf(message);
    if (!block) throw new ChannelError('not found', 404);
    await this.stop(previewId(block));
    return this.status(previewId(block));
  }

  /** Makes a preview ready (or checks one that runs again, since the work changed). Never throws: the status says how it
   *  went. Resolves when it is over. */
  start(block: PreviewBlock): Promise<void> {
    const id = previewId(block);
    let e = this.entries.get(id);
    if (!e) {
      e = { status: stoppedPreview(id), conversationId: block.conversationId, server: block.server, cwd: null, port: null, files: null, devKey: null, gen: 0, work: Promise.resolve() };
      this.entries.set(id, e);
    }
    const entry = e;
    const gen = ++entry.gen;
    entry.asked = undefined;
    entry.declined = undefined;
    this.set(entry, { state: 'preparing', installing: undefined, why: null, detail: null, command: null, changed: undefined });
    const before = entry.work;
    entry.work = before.then(() => this.prepare(entry, gen, block.pages)).catch((err: unknown) => {
      if (entry.gen !== gen || err instanceof Outdated || err instanceof Waiting) return;
      const problem = err instanceof PreviewProblem ? err
        : err instanceof ChannelError ? new PreviewProblem(err.message)
        : err instanceof DevServerError ? new PreviewProblem(err.kind === 'manager' && err.program ? `This project needs ${err.program}, which isn't on this Mac.` : WHY[err.kind], err.message)
        : new PreviewProblem("The page couldn't be opened.", err instanceof Error ? err.message : String(err));
      this.set(entry, { state: 'failed', installing: undefined, why: problem.message, detail: problem.detail?.slice(-DETAIL_MAX) ?? null });
    });
    return entry.work;
  }

  private async prepare(e: Entry, gen: number, pages: PreviewPage[]): Promise<void> {
    const live = () => { if (e.gen !== gen) throw new Outdated(); };
    live();
    const conv = this.channelOf(await this.d.db.getConversation(e.conversationId));
    const cwd = e.cwd = await this.d.workspaces.ensureCwd(conv);
    live();
    const cmd = devCommands(cwd).find((c) => !c.url && (!e.server || c.name === e.server));
    // With no dev server, or one that doesn't know these pages, the folder's own HTML files are served.
    const asFiles = pages.filter((p) => resolveStatic(cwd, p.path.split('?')[0]));
    let base: string;
    // The work has got a dev server since its files were first shown.
    if (cmd && e.files && !e.beside) { const { files } = e; e.files = null; await files.close(); live(); }
    if (cmd && !e.files) {
      // Nothing runs outside the sandbox before the user allowed this exact command for this project. Checked again right
      // before every program starts (the install, its fallback and the server), so a change made meanwhile asks again.
      // The configuration as it is now (or as the server is about to run it), not as it was read above.
      const allowed = (running?: DevCommand) => {
        live();
        const command = startCommand(cwd, running ?? devCommands(cwd).find((c) => !c.url && c.name === cmd.name) ?? cmd);
        const ok = this.allowances.get(conv.workspaceId!, cmd.name);
        if (ok === command) return;
        e.asked = { projectId: conv.workspaceId!, name: cmd.name, command };
        this.set(e, { state: 'waiting', installing: undefined, command, changed: ok !== undefined || undefined });
        throw new Waiting();
      };
      allowed();
      if (needsInstall(cwd)) {
        this.set(e, { installing: true });
        await this.d.devServers.install(cwd, { beforeSpawn: () => allowed() });
        live();
        this.set(e, { installing: undefined });
      }
      try {
        const up = await this.d.devServers.start(cwd, cmd.name, { port: e.port, beforeSpawn: allowed });
        if (e.gen !== gen) { if (!up.reused) await this.d.devServers.stop(up.key); throw new Outdated(); }
        e.devKey = up.key;
        base = up.url;
        const still = () => { live(); if (e.devKey !== up.key) throw new PreviewProblem(WHY.exited); };
        const answers = await Promise.all(pages.map((p) => this.answer(new URL(p.path, up.url).href, still)));
        live();
        if (answers.every((a) => a.status === 404) && asFiles.length) {
          e.devKey = null;
          if (!up.reused) await this.d.devServers.stop(up.key);
          live();
          e.beside = true;
          base = await this.serve(e, cwd);
        }
      } catch (err) {
        if (!(err instanceof DevServerError) || err.kind === 'stopped' || !asFiles.length || existsSync(join(cwd, 'node_modules'))) throw err;
        // The folder holds finished pages beside a script that isn't a web server.
        live();
        e.beside = true;
        base = await this.serve(e, cwd);
      }
    } else {
      if (!asFiles.length) throw new PreviewProblem(WHY.none, `Looked for ${pages.map((p) => p.path).join(', ')} in ${cwd}.`);
      base = await this.serve(e, cwd);
    }
    live();
    e.port = Number(new URL(base).port) || null;
    const url = base.replace(/\/$/, '');
    const seen: PreviewStatus['pages'] = { ...e.status.pages };
    const problems: PreviewProblem[] = [];
    let good = 0;
    for (const p of pages) {
      const href = new URL(p.path, base).href;
      const bad = (why: string, detail: string | null) => { problems.push(new PreviewProblem(why, detail)); seen[p.path] = { title: seen[p.path]?.title ?? '', picture: null, broken: true }; };
      const { status, type, text } = await this.answer(href, live);
      live();
      if (status === 404) { bad("This page isn't there yet.", `${href} answered 404.`); continue; }
      if (status >= 400) { bad('The page opens, but shows an error.', `${href} answered ${status}.\n${text}`); continue; }
      if (type && !/html|xml|pdf|image|text\/plain/i.test(type)) { bad("There's no page to open in this project yet.", `${href} answered ${type}, not a page.`); continue; }
      let look: PageLook;
      try { look = await this.look(href); } catch (err) { live(); bad('The page took too long to load.', err instanceof Error ? err.message : String(err)); continue; }
      live();
      if (look.problem) { bad('The page opens, but shows an error.', look.problem); continue; }
      let picture: number | null = null;
      if (look.picture) { mkdirSync(this.dir, { recursive: true }); writeFileSync(this.pictureFile(e.status.id, p.path), look.picture); picture = Date.now(); }
      seen[p.path] = { title: look.title, picture };
      good += 1;
    }
    this.set(e, { pages: seen, url });
    if (!good) throw problems[0] ?? new PreviewProblem("The page couldn't be opened.");
    this.set(e, { state: 'running' });
  }

  private async serve(e: Entry, cwd: string): Promise<string> {
    e.files ??= await serveFolder(cwd, e.port);
    return e.files.url;
  }

  /** The page's answer. A dev server may build its first page now, or not listen for a moment yet, so this waits. */
  private async answer(href: string, live: () => void): Promise<{ status: number; type: string; text: string }> {
    const until = Date.now() + (this.d.answerMs ?? 60_000);
    let last: unknown = null;
    while (Date.now() < until) {
      live();
      try {
        const res = await fetch(href, { headers: { accept: 'text/html,*/*' }, signal: AbortSignal.timeout(Math.max(1000, until - Date.now())) });
        const type = res.headers.get('content-type') ?? '';
        if (res.status < 500) { await res.body?.cancel(); return { status: res.status, type, text: '' }; }
        const text = (await res.text()).replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1500);
        return { status: res.status, type, text };
      } catch (err) { last = err; await new Promise((r) => setTimeout(r, 300)); }
    }
    throw new PreviewProblem('The page took too long to load.', `${href}: ${last instanceof Error ? last.message : 'no answer'}`);
  }

  /** Stops what runs for a preview. A dev server another preview still shows is left alone. */
  async stop(id: string): Promise<void> {
    const e = this.entries.get(id);
    if (!e) return;
    e.gen += 1;
    const { files, devKey, cwd } = e;
    e.files = null;
    e.beside = undefined;
    e.devKey = null;
    e.asked = undefined;
    if (e.status.state !== 'stopped') this.set(e, { state: 'stopped', installing: undefined, why: null, detail: null, command: null, changed: undefined });
    const shared = (x: Entry) => x !== e && x.cwd === cwd && (x.devKey || x.status.state === 'preparing');
    if (cwd && ![...this.entries.values()].some(shared)) {
      this.d.devServers.cancelInstall(cwd);
      // Still starting: its key isn't known yet, so whatever this preview asked for in the folder goes.
      const cmd = devKey ? null : devCommands(cwd).find((c) => !c.url && (!e.server || c.name === e.server));
      const key = devKey ?? (cmd ? `${cwd}\n${cmd.name}` : null);
      if (key && !files) await this.d.devServers.stop(key);
    }
    await files?.close();
  }

  /** A channel is being archived or deleted: nothing of it may keep running, agents' own dev servers included. */
  async close(conversationId: string): Promise<void> {
    this.pending.delete(conversationId);
    this.rounds.delete(conversationId);
    for (const e of [...this.entries.values()]) if (e.conversationId === conversationId) await this.stop(e.status.id);
    const conv = await this.d.db.getConversation(conversationId);
    const target = conv && await this.d.workspaces.targetFor(conv);
    if (target?.mode === 'worktree') await this.d.devServers.stopIn(target.cwd);
  }

  /** A branch's folder is about to be removed. */
  async closeFolder(cwd: string): Promise<void> {
    for (const e of [...this.entries.values()]) if (e.cwd === cwd) await this.stop(e.status.id);
    await this.d.devServers.stopIn(cwd);
  }

  /** The channel is gone: so are its previews and their pictures. */
  async forget(conversationId: string): Promise<void> {
    await this.close(conversationId);
    for (const [id, e] of [...this.entries]) {
      if (e.conversationId !== conversationId) continue;
      for (const path of Object.keys(e.status.pages)) rmSync(this.pictureFile(id, path), { force: true });
      this.entries.delete(id);
    }
    this.save();
  }

  /** The project was removed from the app: what the user allowed for it goes too. */
  forgetProject(projectId: string): void { this.allowances.forget(projectId); }

  /** The app is stopping. */
  stopAll(): void {
    for (const e of this.entries.values()) { e.gen += 1; void e.files?.close(); e.files = null; }
  }

  // ---- when to show one

  /** Follows the rounds of work, so a preview never depends on the Manager remembering it. Before anything else that
   *  listens for the end of a round and wants to know its preview (chatTasks.ts). */
  watch(orchestrator: Orchestrator): void {
    this.d.bus.subscribe((ev) => {
      if (ev.type === 'turn.started' && !this.rounds.has(ev.conversationId)) {
        const at = ev.startedAt ?? new Date().toISOString();
        this.rounds.set(ev.conversationId, this.before(ev.conversationId, at).catch(() => ({ at, head: null, dirty: new Map(), touched: new Set() })));
      } else if (ev.type === 'turn.done') {
        const paths = toolPaths(ev.message.blocks);
        if (paths.length) void this.rounds.get(ev.message.conversationId)?.then((b) => { for (const p of paths) b.touched.add(p); });
      } else if (ev.type === 'conversation.deleted') void this.forget(ev.conversationId).catch((err) => console.error('previews:', err));
    });
    orchestrator.onIdle((id) => {
      const stopped = orchestrator.unfinished(id)?.outcome === 'stopped';
      const next = (this.finishing.get(id) ?? Promise.resolve()).then(() => this.finishRound(id, stopped)).catch((err) => console.error('previews:', err))
        .finally(() => { if (this.finishing.get(id) === next) this.finishing.delete(id); });
      this.finishing.set(id, next);
    });
    orchestrator.addPmNote((id) => this.note(id));
  }

  /** The newest preview a channel shows, once the round that just ended has got its own. */
  async latest(conversationId: string): Promise<PreviewBlock | null> {
    await this.finishing.get(conversationId);
    const shown = (await this.d.db.listMessages(conversationId)).filter((m) => previewOf(m)).at(-1);
    return shown ? previewOf(shown) : null;
  }

  private async folderOf(conversationId: string): Promise<{ conv: ConversationWithMembers; cwd: string; repo: string | null } | null> {
    const conv = await this.d.db.getConversation(conversationId);
    if (!conv || conv.kind !== 'group' || !conv.workspaceId || conv.archivedAt || isProjectPlanningChannel(conv)) return null;
    const target = await this.d.workspaces.targetFor(conv);
    const ws = await this.d.db.getWorkspace(conv.workspaceId);
    return { conv, cwd: target.cwd, repo: target.mode === 'worktree' && ws?.path ? ws.path : null };
  }

  /** Lanes report in their own way, and only their merge is the result. */
  private async inLaneRun(id: string): Promise<boolean> {
    const { state, plan } = await this.d.db.getLaneData(id);
    return plan ? (plan as { phase?: string }).phase !== 'reported' : !!state;
  }

  private async before(id: string, at: string): Promise<Before> {
    const none: Before = { at, head: null, dirty: new Map(), touched: new Set() };
    const f = await this.folderOf(id);
    if (!f?.repo || !existsSync(f.cwd)) return none;
    try {
      const head = (await git(f.cwd, ['rev-parse', 'HEAD'])).trim();
      const dirty = new Map((await changedFrom(f.cwd, head)).map((p) => [p, mtime(join(f.cwd, p))]));
      return { ...none, head, dirty };
    } catch { return none; }
  }

  /** The pages on which this round's changes can be seen. */
  private async pagesOf(id: string, b: Before | null): Promise<string[]> {
    const f = await this.folderOf(id);
    if (!f || !b || !existsSync(f.cwd)) return [];
    const prefix = `${f.cwd}/`;
    const changed = new Set([...b.touched].flatMap((p) => (p.startsWith(prefix) ? [p.slice(prefix.length)] : p.startsWith('/') ? [] : [p])));
    if (f.repo && isGitRepo(f.cwd)) {
      try {
        // A branch made in this round starts where the project's own does.
        const head = b.head ?? (await git(f.cwd, ['merge-base', 'HEAD', f.conv.baseBranch ?? defaultBranch(f.repo)])).trim();
        for (const p of await changedFrom(f.cwd, head)) if (b.dirty.get(p) !== mtime(join(f.cwd, p))) changed.add(p);
      } catch { /* the tools' own paths still count */ }
    }
    return visiblePages(f.cwd, [...changed]);
  }

  /** For the Manager's turns in a channel: what can be seen of this round's work, and a preview that didn't open. */
  private async note(id: string): Promise<string> {
    const lines: string[] = [];
    const pages = await this.inLaneRun(id) ? [] : await this.pagesOf(id, await this.rounds.get(id) ?? null);
    if (pages.length) {
      lines.push(
        `(From the app: this round changed something the user can look at: ${pages.map((p) => (p === '/' ? 'the home page (/)' : p)).join(', ')}.`,
        `Unless it isn't worth a look yet, call show_preview for it before you reply, then say in one plain line that it's below,`,
        `like "Here's your page, have a look." No addresses, and no talk of servers or ports.)`,
      );
    }
    const mine = [...this.entries.values()].filter((e) => e.conversationId === id);
    if (mine.some((e) => e.status.state === 'waiting')) {
      lines.push("(From the app: the preview is waiting for the user to allow the project's start command on its card. Nothing runs until they do.)");
    } else if (mine.some((e) => e.declined && e.status.state === 'stopped')) {
      lines.push("(From the app: the user didn't allow the project's start command, so there is no preview. Don't ask for one again unless they want it.)");
    }
    const failed = mine.find((e) => e.status.state === 'failed')?.status;
    if (failed) {
      lines.push(`(From the app: the last preview didn't open. ${failed.why ?? ''} ${(failed.detail ?? '').replace(/\s+/g, ' ').slice(-700)}`,
        `If an agent can fix that, assign it. Tell the user only what it means for them.)`);
    }
    return lines.join('\n');
  }

  /** The round is over. When it changed something to look at and the message that ends it has no card, it gets one. */
  private async finishRound(id: string, stopped: boolean): Promise<void> {
    const round = this.rounds.get(id);
    this.rounds.delete(id);
    const before = await round;
    const asked = this.pending.get(id);
    this.pending.delete(id);
    if (!before) return;
    const last = (await this.d.db.listMessages(id)).filter((m) => m.sender === 'agent' && m.kind !== 'routing' && m.createdAt >= before.at).at(-1);
    if (!last || previewOf(last)) return;
    const pages = asked || stopped || await this.inLaneRun(id) ? [] : await this.pagesOf(id, before);
    const block = asked ?? (pages.length ? this.block(id, pages.map((path) => ({ name: '', path }))) : null);
    if (!block) return;
    await this.attach(last, block);
    if (!asked) void this.start(block);
  }

  private async attach(message: Message, block: PreviewBlock): Promise<void> {
    const next = await this.d.db.updateMessage(message.id, { text: message.text, blocks: [...message.blocks, block] }, message.blocks);
    if (next) this.d.bus.emit({ type: 'message.updated', message: next });
  }

  /** The lanes were merged and their report is posted: what all of them changed together is the result. */
  async finishLanes(id: string): Promise<void> {
    const last = (await this.d.db.listMessages(id)).filter((m) => m.sender === 'agent').at(-1);
    const pages = await this.pagesOf(id, { at: '', head: null, dirty: new Map(), touched: new Set() });
    if (!last || previewOf(last) || !pages.length) return;
    const block = this.block(id, pages.map((path) => ({ name: '', path })));
    await this.attach(last, block);
    void this.start(block);
  }
}

const git = async (dir: string, args: string[]) => (await exec('git', ['-C', dir, ...args], { maxBuffer: 16 * 1024 * 1024 })).stdout;
const mtime = (path: string) => { try { return statSync(path).mtimeMs; } catch { return 0; } };

/** Files that differ from a commit: committed since, edited, or new. */
async function changedFrom(cwd: string, head: string): Promise<string[]> {
  const list = async (args: string[]) => (await git(cwd, args)).split('\0').filter(Boolean);
  return [...new Set([...await list(['diff', '--name-only', '-z', head]), ...await list(['ls-files', '--others', '--exclude-standard', '-z'])])];
}

/** The files a reply's tool calls wrote, on every engine. */
function toolPaths(blocks: MessageBlock[]): string[] {
  return blocks.flatMap((b) => {
    if (b.type === 'file_changes') return b.files.map((f) => f.path);
    if (b.type !== 'tool_use' || !['Edit', 'Write', 'MultiEdit'].includes(b.name)) return [];
    const input = (b.input ?? {}) as { file_path?: unknown; changes?: { path?: unknown }[] };
    return [input.file_path, ...(Array.isArray(input.changes) ? input.changes.map((c) => c?.path) : [])].filter((p): p is string => typeof p === 'string');
  });
}
