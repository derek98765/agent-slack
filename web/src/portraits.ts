import { useEffect } from 'react';
import { create } from 'zustand';
import { BUILT_IN_TEMPLATES } from 'shared';
import { api } from './api.ts';

/** The full-body portraits an agent can pick in its form: every image in images/portraits, by file name. Add a file
 *  there and it shows up; an agent stores the file name (Agent.portrait). */
const files = import.meta.glob('./images/portraits/*.{png,jpg,jpeg,webp,avif}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export interface Portrait { id: string; url: string }

const all = Object.entries(files).map(([path, url]) => ({ id: path.slice(path.lastIndexOf('/') + 1), url }));
const isNone = (p: Portrait) => /^none\./.test(p.id);
const isMinds = (p: Portrait) => /^minds\./.test(p.id);

export const PORTRAITS: Portrait[] = all.filter((p) => !isNone(p) && !isMinds(p)).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));

/** `none.*` in the same folder: a faceless figure shown for "no portrait" and while a new one is being drawn. Never
 *  picked itself. */
export const NONE_PORTRAIT_URL: string | null = all.find(isNone)?.url ?? null;

/** `minds.*` in the same folder: shown for a Mind that hasn't picked its own portrait. Never picked itself. */
export const MINDS_PORTRAIT_URL: string | null = all.find(isMinds)?.url ?? null;

/** A portrait made with Generate (server/src/portraitGen.ts): kept in the data folder and served by the API. */
const GENERATED = /^gen-[0-9a-z-]+\.(png|webp)$/;
const generatedUrl = (id: string) => `/api/portraits/${encodeURIComponent(id)}`;

/** Saved agents can still refer to the duplicate portrait's old filename. */
export const canonicalPortraitId = (id: string | null | undefined): string | null =>
  id === 'hip-hop-kid.webp' ? 'derek-fung.webp' : id ?? null;

export function portraitUrl(id: string | null | undefined): string | null {
  const canonical = canonicalPortraitId(id);
  return PORTRAITS.find((p) => p.id === canonical)?.url ?? (canonical && GENERATED.test(canonical) ? generatedUrl(canonical) : null);
}

/** The generated portraits, after the built-ins in the picker. Loaded once; Generate adds to it. */
export const useGeneratedPortraits = create<{ list: Portrait[]; loaded: boolean; load: () => void; add: (id: string) => void }>((set, get) => ({
  list: [], loaded: false,
  load: () => {
    if (get().loaded) return;
    set({ loaded: true });
    api.portraits().then((list) => set({ list })).catch(() => set({ loaded: false }));
  },
  add: (id) => { if (!get().list.some((p) => p.id === id)) set({ list: [...get().list, { id, url: generatedUrl(id) }] }); },
}));

/** Every portrait the picker steps through: the built-ins, then the generated ones. */
export function usePortraitList(): Portrait[] {
  const { list, load } = useGeneratedPortraits();
  useEffect(load, [load]);
  return list.length ? [...PORTRAITS, ...list] : PORTRAITS;
}

/** A random portrait other than `current` (Randomize). */
export function randomPortrait(list: Portrait[], current: string | null, rand: () => number = Math.random): string | null {
  const others = list.filter((p) => p.id !== current);
  return others.length ? others[Math.floor(rand() * others.length)].id : list[0]?.id ?? null;
}

/** The portrait a new agent starts on: its template's own (BUILT_IN_TEMPLATES), a random one otherwise. */
export function startingPortrait(templateId?: string): string | null {
  if (!PORTRAITS.length) return null;
  const own = BUILT_IN_TEMPLATES.find((t) => t.id === templateId)?.portrait;
  if (own && PORTRAITS.some((p) => p.id === own)) return own;
  return PORTRAITS[Math.floor(Math.random() * PORTRAITS.length)].id;
}
