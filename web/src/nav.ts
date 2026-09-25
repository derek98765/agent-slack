import { create } from 'zustand';
import { useStore, type View } from './store.ts';

interface Place { view: View; activeId: string | null; agentPage: string | null }

interface Nav {
  places: Place[];
  index: number;
  back: () => void;
  forward: () => void;
}

let applying = false;

const same = (a: Place, b: Place) => a.view === b.view && a.activeId === b.activeId && a.agentPage === b.agentPage;

/** Moves the app to a remembered place. A conversation that is gone is skipped by the caller. */
async function go(p: Place) {
  applying = true;
  try {
    const s = useStore.getState();
    if (p.activeId && p.activeId !== s.activeId) await s.select(p.activeId);
    useStore.setState({ agentPage: p.agentPage });
    useStore.getState().setView(p.view);
  } finally { applying = false; }
}

const exists = (p: Place) => !p.activeId || useStore.getState().conversations.some((c) => c.id === p.activeId);

/** Slack-style back / forward through where the user has been (view, conversation, agent page). */
export const useNav = create<Nav>((set, get) => ({
  places: [],
  index: -1,
  back: () => {
    let i = get().index - 1;
    while (i >= 0 && !exists(get().places[i])) i--;
    if (i < 0) return;
    set({ index: i });
    void go(get().places[i]);
  },
  forward: () => {
    const { places } = get();
    let i = get().index + 1;
    while (i < places.length && !exists(places[i])) i++;
    if (i >= places.length) return;
    set({ index: i });
    void go(places[i]);
  },
}));

/** Records every place the user lands on. Returns the unsubscribe. */
export function trackNav(): () => void {
  const record = () => {
    if (applying) return;
    const s = useStore.getState();
    const here: Place = { view: s.view, activeId: s.activeId, agentPage: s.agentPage };
    const { places, index } = useNav.getState();
    if (index >= 0 && same(places[index], here)) return;
    useNav.setState({ places: [...places.slice(0, index + 1), here].slice(-50), index: Math.min(index + 1, 49) });
  };
  record();
  return useStore.subscribe(record);
}
