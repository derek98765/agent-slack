import { create } from 'zustand';
import type { SetupProviders, SetupState } from 'shared';
import type { SetupView } from './motion.ts';
import { api, HttpError } from './api.ts';

/** Why the app couldn't open. `unreachable`: the API server didn't answer at all (down, or still starting), so the
 *  opening screen keeps trying by itself. Otherwise the server answered with `message`. `detail` is the technical line
 *  shown under Show details. */
export interface SetupLoadError {
  unreachable: boolean;
  message: string;
  detail: string;
}

interface SetupStore {
  state: SetupState | null;
  error: SetupLoadError | null;
  /** A load is under way (the first one, or a retry after an error). */
  loading: boolean;
  /** Which setup step shows once the server is past Welcome: name the Manager, connect a subscription, pick its model.
   *  `welcome` is Back from the first step. Not saved: a reload starts at the first step. */
  step: SetupView;
  setState: (state: SetupState) => void;
  load: () => Promise<void>;
  /** The providers' status, for the first chat's team card (which agents need Codex). Null until first read. */
  providers: SetupProviders | null;
  /** Reads the providers again (`fresh` skips the server's one-minute cache). A failed read keeps the last one. */
  loadProviders: (fresh?: boolean) => Promise<SetupProviders | null>;
}

function loadError(error: unknown): SetupLoadError {
  if (error instanceof HttpError) {
    const detail = `GET /api/setup · ${error.status}${error.said ? '' : ` ${error.message}`}`;
    return error.said
      ? { unreachable: false, message: error.message, detail }
      : { unreachable: error.status >= 500, message: error.message, detail };
  }
  // fetch itself failed: no connection at all.
  const message = error instanceof Error ? error.message : 'Could not load setup.';
  return { unreachable: error instanceof TypeError, message, detail: `GET /api/setup · ${message}` };
}

let providersRead: Promise<SetupProviders | null> | null = null;

export const useSetup = create<SetupStore>((set, get) => ({
  state: null,
  error: null,
  loading: false,
  step: 'name',
  setState: (state) => set({ state, error: null }),
  load: async () => {
    set({ loading: true });
    try {
      set({ state: await api.setup(), error: null, loading: false });
    } catch (error) {
      set({ error: loadError(error), loading: false });
    }
  },
  providers: null,
  loadProviders: (fresh = false) => {
    // Several cards may ask at once: they share one read, unless a fresh one is asked for.
    if (providersRead && !fresh) return providersRead;
    const read = api.setupProviders(fresh)
      .then((providers) => { set({ providers }); return providers; })
      .catch(() => get().providers)
      .finally(() => { if (providersRead === read) providersRead = null; });
    providersRead = read;
    return read;
  },
}));
