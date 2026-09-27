/** The full-body portraits an agent can pick in its form: every image in images/portraits, by file name. Add a file
 *  there and it shows up; an agent stores the file name (Agent.portrait). */
const files = import.meta.glob('./images/portraits/*.{png,jpg,jpeg,webp,avif}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export interface Portrait { id: string; url: string }

export const PORTRAITS: Portrait[] = Object.entries(files)
  .map(([path, url]) => ({ id: path.slice(path.lastIndexOf('/') + 1), url }))
  .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));

export const portraitUrl = (id: string | null | undefined): string | null => PORTRAITS.find((p) => p.id === id)?.url ?? null;

/** The portrait a new agent starts on: the same one for a template every time (by its id), a random one otherwise. */
export function startingPortrait(templateId?: string): string | null {
  if (!PORTRAITS.length) return null;
  if (!templateId) return PORTRAITS[Math.floor(Math.random() * PORTRAITS.length)].id;
  let h = 0;
  for (const ch of templateId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PORTRAITS[h % PORTRAITS.length].id;
}
