import YAML from 'yaml';

export function splitFrontmatter(text: string): { front: string; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(text);
  if (!m) throw new Error('missing YAML frontmatter (--- ... ---)');
  return { front: m[1], body: m[2] };
}

/** An agent file's frontmatter, as forgiving as Claude Code: a one-line value with a colon in it ("description: Merges
 *  pages: one at a time") is not valid YAML, so such files are read again with their one-line values quoted. */
export function parseAgentFront(front: string): Record<string, unknown> {
  const parse = (s: string) => (YAML.parse(s) ?? {}) as Record<string, unknown>;
  try { return parse(front); } catch {
    return parse(front.replace(/^([\w-]+):[ \t]+(?!["'[{|>])(.*\S)[ \t]*$/gm, (_m, key: string, value: string) => `${key}: ${JSON.stringify(value)}`));
  }
}
