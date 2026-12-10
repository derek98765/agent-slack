import { create } from 'zustand';
import type { SetupState } from 'shared';
import type { SetupView } from './motion.ts';
import { api } from './api.ts';

interface SetupStore {
  state: SetupState | null;
  error: string | null;
  /** Which setup step shows once the server is past Welcome: name the Manager, connect a subscription, pick its model.
   *  `welcome` is Back from the first step. Not saved: a reload starts at the first step. */
  step: SetupView;
  setState: (state: SetupState) => void;
  load: () => Promise<void>;
}

export const useSetup = create<SetupStore>((set) => ({
  state: null,
  error: null,
  step: 'name',
  setState: (state) => set({ state, error: null }),
  load: async () => {
    try {
      set({ state: await api.setup(), error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Could not load setup.' });
    }
  },
}));
