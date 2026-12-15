/** A new project's name is also its folder's: no slashes, and not "." or "..". The server checks the same. */
export function isFolderName(raw: string): boolean {
  const s = raw.trim();
  return !!s && !/[/\\]/.test(s) && s !== '.' && s !== '..';
}

/** Budget field: blank = no budget; otherwise must be a non-negative number. Never silently drop a typo. */
export function parseBudget(raw: string): { value: number | null } | { error: string } {
  const s = raw.trim();
  if (s === '') return { value: null };
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return { error: 'Max budget must be a number of dollars above 0, e.g. 2.5 (leave blank for no limit)' };
  return { value: n };
}
