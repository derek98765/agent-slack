import { create } from 'zustand';
import type { SetupState } from 'shared';
import { api } from './api.ts';

interface SetupStore {
  state: SetupState | null;
  error: string | null;
  setState: (state: SetupState) => void;
  load: () => Promise<void>;
}

export const useSetup = create<SetupStore>((set) => ({
  state: null,
  error: null,
  setState: (state) => set({ state, error: null }),
  load: async () => {
    try {
      set({ state: await api.setup(), error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Could not load setup.' });
    }
  },
}));
