// A DM in No project that names a project in plain words or gives a folder path (stage 47): which project it means.
// The server reads it before the turn, as it does a `#project` mention, since an agent's folder is fixed for a turn.

import type { Workspace } from './index.ts';

/** move: the message clearly means this project. ask: it probably does, but the name is a common word ("web", "api"),
 *  so the user is asked first. folder: paths that belong to no project (the server checks they exist). */
export type ProjectHint<W> =
  | { kind: 'move'; workspace: W; via: 'path' | 'name' }
  | { kind: 'ask'; workspace: W }
  | { kind: 'folder'; paths: string[] };

/** Project names that are also everyday or code words. Alone after "in" or "on" they don't move a chat: the user is
 *  asked, and only a clear cue ("the web project", "move this chat to web") moves it. Names of 3 letters or fewer count too. */
const COMMON_NAMES = new Set([
  'web', 'api', 'app', 'apps', 'site', 'website', 'server', 'client', 'docs', 'doc', 'data', 'core', 'main', 'test', 'tests',
  'frontend', 'backend', 'front', 'back', 'mobile', 'design', 'admin', 'shared', 'common', 'lib', 'libs', 'tools', 'tool',
  'scripts', 'script', 'infra', 'home', 'work', 'notes', 'blog', 'chat', 'dashboard', 'demo', 'sandbox', 'playground',
  'landing', 'marketing', 'studio', 'platform', 'service', 'services', 'worker', 'bot', 'agent', 'agents', 'config',
  'project', 'projects', 'repo', 'code', 'source', 'build', 'dev', 'prod', 'staging', 'release', 'master', 'scratch',
  'temp', 'tmp', 'misc', 'old', 'new', 'next', 'beta', 'alpha', 'store', 'shop', 'auth', 'login', 'search', 'email',
  'mail', 'files', 'assets', 'images', 'content', 'portal', 'hub', 'engine', 'game', 'games', 'kit', 'base', 'starter',
  'template', 'templates', 'examples', 'example', 'sample', 'playbook', 'research', 'ops', 'support', 'help', 'ai',
]);

export const isCommonProjectName = (name: string) => {
  const n = name.trim().toLowerCase();
  return n.length <= 3 || COMMON_NAMES.has(n);
};

/** Fenced code, link targets and URLs: nothing in them is a path or a project name. Inline code still counts for paths
 *  ("work in `~/Projects/foo`"), not for names. */
const FENCED_OR_URL = /```[\s\S]*?(?:```|$)|\]\([^)]*\)|<[a-z]+:[^>\s]*>|\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const INLINE_CODE = /`[^`\n]*`/g;
const blank = (s: string) => ' '.repeat(s.length);

/** `~/x` or `/a/b` after a space, quote, bracket or the start. A path to `/x` alone (one part, like a route `/api`) or
 *  to the home folder itself doesn't count. */
const PATH_TOKEN = /(^|[\s([{"'`“‘<>=,:;])((?:~|\/)[^\s"'`“”‘’<>()[\]{},;]*)/g;

/** `.` and `..` resolved, no trailing or double slash. Posix only: the server runs on macOS or Linux. */
export function normalizePath(p: string): string {
  const out: string[] = [];
  for (const part of p.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `/${out.join('/')}`;
}

/** The folder paths a message gives, absolute and normalized, `~` read as `home`. */
export function pathsIn(text: string, home: string): string[] {
  const plain = text.replace(FENCED_OR_URL, blank).replace(INLINE_CODE, (m) => ` ${m.slice(1, -1)} `);
  const out: string[] = [];
  for (const m of plain.matchAll(PATH_TOKEN)) {
    const raw = m[2].replace(/[.,:;!?]+$/, '');
    if (raw.startsWith('~') && raw !== '~' && !raw.startsWith('~/')) continue; // ~other-user
    const abs = raw.startsWith('~') ? `${home}/${raw.slice(1)}` : raw;
    const p = normalizePath(abs);
    if (p === normalizePath(home) || (!raw.startsWith('~') && p.split('/').length < 3)) continue;
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

const inside = (p: string, root: string) => {
  const r = normalizePath(root);
  return p === r || p.startsWith(r === '/' ? '/' : `${r}/`);
};

/** The project a path is in: the one with the deepest folder around it (projects can nest). */
export function projectOfPath<W extends Pick<Workspace, 'id' | 'path'>>(path: string, workspaces: W[]): W | null {
  let best: W | null = null;
  for (const w of workspaces) {
    if (w.path && inside(path, w.path) && (!best || normalizePath(w.path).length > normalizePath(best.path!).length)) best = w;
  }
  return best;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** "Hello Minds", "hello-minds" and "hello_minds" are the same name. Not part of a path, file, `#` or `@` mention. */
const keyPattern = (k: string) => `(?<![\\w@#/.\\\\-])${escape(k).replace(/[-\s_]+/g, '[-\\s_]+')}(?![\\w/\\\\-]|\\.\\w)`;
const ARTICLE = '(?:(?:the|this|our|my|your)\\s+)?';
const KIND = '(?:project|repo|repository|codebase|workspace)';
/** A clause ends at a sentence mark, a colon, a semicolon, a comma, a dash, a line break or "but": "not in opstack, in
 *  agent-slack" names agent-slack, and "don't forget: work on opstack" names opstack. */
const CLAUSE_BREAK = /[.!?;:,\n\u2013\u2014]|\s-\s|\bbut\b/gi;
/** Earlier in the clause: "not in opstack", "I don't want to work on opstack", "never planning to touch opstack". The
 *  name is ruled out, not chosen. "Don't forget" and "don't hesitate" don't negate what follows. */
const NEGATED = /\b(?:not|never|no\s+longer|outside(?:\s+of)?|instead\s+of|rather\s+than|without|except)\b|n't\b(?!\s+(?:forget|hesitate)\b)/i;
/** A comparison right before the cue ("like in opstack", "unlike in opstack", "as we did in opstack") or a past mention
 *  before the name in its clause ("the bug I saw in opstack"): the project may only be talked about. A comparison
 *  ignores the name; a past mention asks with the card instead of moving, unless the clause starts with an instruction
 *  ("check what was wrong in opstack"). Past words after the name ("work in opstack and fix what was failing") don't
 *  count. "I'd like to work on opstack" is not a comparison: "like" counts only right before the cue. */
const COMPARED_BEFORE = /\b(?:like|unlike|similar\s+to|same\s+as|compared\s+(?:to|with)|than|as\s+(?:we|you|i|they|he|she|it)\s+(?:did|do|does|had|have)(?:\s+(?:it|this|that))?)\s*$/i;
const PAST = /\b(?:saw|seen|noticed|found|used\s+to|was|were|had|did|last\s+(?:week|month|year|time)|yesterday|ago|earlier|previously)\b/i;

/** A clause that starts with an instruction, maybe after "please" or "can you": past words in it describe the work. */
const INSTRUCTION = /^\s*(?:(?:please|pls|now|ok(?:ay)?|so|and|then)\s+)*(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?)?(?:fix|check|work|look|find|debug|see|make|add|update|review|investigate|run|test|help|build|write|change|refactor|open|edit|figure|sort|clean|remove|delete|rename|move|go|start|continue|finish|implement|create|set|try|explain|show|tell|read)\b/i;

/** The clause around [start, end): from the last break before it to the next one after it. */
function clauseAround(text: string, start: number, end: number): { before: string; after: string } {
  let from = 0;
  let to = text.length;
  for (const m of text.matchAll(CLAUSE_BREAK)) {
    if (m.index + m[0].length <= start) from = m.index + m[0].length;
    else if (m.index >= end) { to = m.index; break; }
  }
  return { before: text.slice(from, start), after: text.slice(end, to) };
}

/** After a common-word name, a weak cue only counts at the end of a clause: "fix it in web." but not "in web browsers". */
const CLAUSE_END = /^\s*(?:$|[.,;:!?)\n])/;

interface NameHit { start: number; end: number; strong: boolean; weak: boolean; unsure: boolean }

function nameHits(plain: string, key: string, common: boolean): NameHit[] {
  const k = keyPattern(key);
  const strong = [
    `(?:the|this|our|my|your)\\s+(${k})(?:'s)?\\s+${KIND}\\b`,
    `\\b${KIND}\\s+(?:called|named)\\s+["'“]?(${k})`,
    `\\b(?:move|switch|take)\\s+(?:this\\s+|the\\s+)?(?:chat|conversation|dm)\\s+(?:over\\s+)?(?:to|into)\\s+${ARTICLE}(${k})`,
  ];
  // "opstack project" names ours; "a web project" is a kind of project, so a common name needs "the" (a strong cue).
  // "on the web" is the web: a common name after "in" or "to" counts only bare ("in web").
  const art = common ? '' : ARTICLE;
  const weak = [
    `\\b(?:in|on|inside|within|into)\\s+${art}(${k})`,
    ...(common ? [] : [`(?<![\\w-])(${k})(?:'s)?\\s+${KIND}\\b`]),
    `\\b(?:switch|move|go|head)\\s+(?:over\\s+|back\\s+)?(?:to|into)\\s+${art}(${k})`,
  ];
  const hits: NameHit[] = [];
  const scan = (patterns: string[], isStrong: boolean) => {
    for (const p of patterns) {
      for (const m of plain.matchAll(new RegExp(p, 'gi'))) {
        const start = m.index + m[0].indexOf(m[1]);
        const end = start + m[1].length;
        const { before } = clauseAround(plain, m.index, m.index + m[0].length);
        if (NEGATED.test(before) || COMPARED_BEFORE.test(before)) continue;
        const unsure = PAST.test(before) && !INSTRUCTION.test(before);
        if (!isStrong && common && !CLAUSE_END.test(plain.slice(m.index + m[0].length))) continue;
        hits.push({ start, end, strong: isStrong, weak: !isStrong, unsure });
      }
    }
  };
  scan(strong, true);
  scan(weak, false);
  return hits;
}

/** The project a message names in plain words, and how sure that is. Several different projects: none (null). */
export function namedProject<W extends Pick<Workspace, 'id' | 'name'>>(text: string, workspaces: W[]): { workspace: W; sure: boolean } | null {
  const plain = text.replace(FENCED_OR_URL, blank).replace(INLINE_CODE, blank).replace(PATH_TOKEN, (m) => blank(m));
  const found: { ws: W; hit: NameHit; sure: boolean; len: number }[] = [];
  for (const w of workspaces) {
    const common = isCommonProjectName(w.name);
    for (const key of new Set([w.name.trim().toLowerCase(), slug(w.name)].filter(Boolean))) {
      for (const hit of nameHits(plain, key, common)) found.push({ ws: w, hit, sure: (hit.strong || !common) && !hit.unsure, len: hit.end - hit.start });
    }
  }
  // "Hello" inside a hit for "Hello Minds" is the longer name, not a second project.
  const kept = found.filter((f) => !found.some((g) => g.len > f.len && g.hit.start <= f.hit.start && g.hit.end >= f.hit.end));
  const ids = new Set(kept.map((f) => f.ws.id));
  if (ids.size !== 1) return null;
  return { workspace: kept[0].ws, sure: kept.some((f) => f.sure) };
}

/** What a DM message says about where to work: a path inside a project moves there, so does a clear project name; a
 *  common-word name asks; paths outside every project are offered as a new project. Paths and names that point at
 *  different projects cancel out (null), and so do paths into several projects. */
export function projectHint<W extends Pick<Workspace, 'id' | 'name' | 'path'>>(text: string, workspaces: W[], home: string): ProjectHint<W> | null {
  const paths = pathsIn(text, home);
  const inProjects = paths.map((p) => projectOfPath(p, workspaces)).filter((w): w is W => !!w);
  const pathIds = new Set(inProjects.map((w) => w.id));
  if (pathIds.size > 1) return null;
  const named = namedProject(text, workspaces);
  const byPath = inProjects[0] ?? null;
  if (byPath && named && named.workspace.id !== byPath.id) return null;
  if (byPath) return { kind: 'move', workspace: byPath, via: 'path' };
  if (named) return named.sure ? { kind: 'move', workspace: named.workspace, via: 'name' } : { kind: 'ask', workspace: named.workspace };
  return paths.length ? { kind: 'folder', paths } : null;
}
