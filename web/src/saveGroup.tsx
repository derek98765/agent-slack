import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

/** One section of a form that saves with a shared "Save changes" button. `check` runs before anything is saved:
 *  it returns (or resolves with) an error to show, '' to cancel quietly (e.g. the user declined a confirm), or null to go ahead. */
export interface Saver {
  dirty: boolean;
  check?: () => string | null | Promise<string | null>;
  save: () => Promise<void>;
}

interface Registry { set: (key: string, saver: Saver | null) => void }
const Ctx = createContext<Registry | null>(null);

/** Collects the sections' savers. `saveAll` checks every dirty section, then saves them in order. */
export function useSaveGroup() {
  const savers = useRef(new Map<string, Saver>());
  const [dirtyKeys, setDirtyKeys] = useState<string[]>([]);
  const registry = useRef<Registry>({
    set: (key, saver) => {
      if (saver) savers.current.set(key, saver); else savers.current.delete(key);
      const dirty = !!saver?.dirty;
      setDirtyKeys((ks) => (ks.includes(key) === dirty ? ks : dirty ? [...ks, key] : ks.filter((k) => k !== key)));
    },
  }).current;

  /** Resolves with an error message, '' if cancelled, or null when everything saved. */
  const saveAll = useCallback(async (): Promise<string | null> => {
    const dirty = [...savers.current.values()].filter((s) => s.dirty);
    for (const s of dirty) {
      const problem = (await s.check?.()) ?? null;
      if (problem !== null) return problem;
    }
    for (const s of dirty) {
      try { await s.save(); } catch (e) { return e instanceof Error ? e.message : String(e); }
    }
    return null;
  }, []);

  const Provider = useCallback(({ children }: { children: React.ReactNode }) => <Ctx.Provider value={registry}>{children}</Ctx.Provider>, [registry]);
  return { Provider, dirty: dirtyKeys.length > 0, saveAll };
}

/** Registers a section with the surrounding save group. Returns false outside one, so the section shows its own button. */
export function useSaver(key: string, saver: Saver): boolean {
  const reg = useContext(Ctx);
  const latest = useRef(saver);
  latest.current = saver;
  // The group always calls the latest closures; only a dirty change needs to re-render the footer.
  useEffect(() => {
    reg?.set(key, { get dirty() { return latest.current.dirty; }, check: async () => (await latest.current.check?.()) ?? null, save: () => latest.current.save() });
  }, [reg, key, saver.dirty]);
  useEffect(() => () => reg?.set(key, null), [reg, key]);
  return !!reg;
}
