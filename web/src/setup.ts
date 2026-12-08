import { create } from 'zustand';
import type { SetupState } from 'shared';
import { api } from './api.ts';

interface SetupStore {
  state: SetupState | null;
  error: string | null;
  /** Past setup's step 1 (Connect) and on step 2 (the Manager). Not saved: a reload starts at step 1. */
  connected: boolean;
  setState: (state: SetupState) => void;
  load: () => Promise<void>;
}

export const useSetup = create<SetupStore>((set) => ({
  state: null,
  error: null,
  connected: false,
  setState: (state) => set({ state, error: null }),
  load: async () => {
    try {
      set({ state: await api.setup(), error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Could not load setup.' });
    }
  },
}));
