import { create } from 'zustand';
import { modeOf, useStore, type ChatMode, type View } from './store.ts';
import { useMenu } from './menu.tsx';

/** `agentPage`: the profile on screen, in Chat (`agentPage`) or over the Agents grid (`agentsProfile`). `home`: Home fills
 *  Chat's main pane. `mode`: the sidebar's list then (stage 50). Switching lists is no new place; going back, a
 *  conversation shows beside its own list, so Back never lands on the wrong one. */
interface Place { view: View; activeId: string | null; agentPage: string | null; home: boolean; mode: ChatMode }

interface Nav {
  places: Place[];
  index: number;
  back: () => void;
  forward: () => void;
}

/** Back and Forward moves not finished yet: what shows on the way is no new place. */
let applying = 0;

const same = (a: Place, b: Place) => a.view === b.view && a.activeId === b.activeId && a.agentPage === b.agentPage && a.home === b.home;

/** Moves the app to a remembered place, one at a time: two quick presses must not mix their places. */
let moving: Promise<void> = Promise.resolve();
function go(p: Place) {
  applying++;
  moving = moving.then(() => move(p)).catch(() => { /* the server is away: the next press tries again */ }).finally(() => { applying--; });
}

/** A conversation that is gone is skipped by the caller. */
async function move(p: Place) {
  const s = useStore.getState();
  if (p.activeId && p.activeId !== s.activeId) await s.select(p.activeId);
  if (p.view === 'chat') {
    useStore.setState({ agentPage: p.agentPage, home: p.home });
    // The conversation's own list, with its group opened so its row is marked (stage 50); Home is in Projects; an agent's
    // page keeps the list it was seen with.
    const conversation = p.activeId && !p.home && !p.agentPage ? p.activeId : null;
    s.setChatMode(p.home ? 'projects' : (conversation && modeOf(useStore.getState().conversations, conversation)) || p.mode);
    if (conversation) s.openGroupOf(conversation);
  }
  useStore.getState().setView(p.view);
  if (p.view === 'agents') useStore.setState({ agentsProfile: p.agentPage });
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
    go(get().places[i]);
  },
  forward: () => {
    const { places } = get();
    let i = get().index + 1;
    while (i < places.length && !exists(places[i])) i++;
    if (i >= places.length) return;
    set({ index: i });
    go(places[i]);
  },
}));

/** A profile's Back over the Agents grid: the same step as the top bar's back arrow when the grid is the place before,
 *  so the two always agree; else straight to the grid. Search, chip and sort are kept (`useAgentsPage`). */
export function closeAgentsProfile(): void {
  const { places, index, back } = useNav.getState();
  const before = places[index - 1];
  if (before && before.view === 'agents' && !before.agentPage) back();
  else useStore.setState({ agentsProfile: null });
}

/** Records every place the user lands on. Returns the unsubscribe. */
export function trackNav(): () => void {
  const record = () => {
    if (applying) return;
    const s = useStore.getState();
    if (s.view === 'chat' && !s.activeId && !s.agentPage && !s.home) return; // still loading
    // Only Chat and Activity show a conversation: one that changes under another view is no new place.
    const shows = s.view === 'chat' || s.view === 'activity';
    const here: Place = {
      view: s.view, activeId: shows ? s.activeId : null, agentPage: s.view === 'chat' ? s.agentPage : s.view === 'agents' ? s.agentsProfile : null,
      home: s.view === 'chat' && s.home, mode: s.chatMode,
    };
    const { places, index } = useNav.getState();
    if (index >= 0 && same(places[index], here)) return;
    useNav.setState({ places: [...places.slice(0, index + 1), here].slice(-50), index: Math.min(index + 1, 49) });
  };
  record();
  return useStore.subscribe(record);
}

/** A link to a conversation, optionally jumping to one message. */
export function linkTo(conversationId: string, messageId?: string): string {
  const hash = `#/c/${encodeURIComponent(conversationId)}${messageId ? `/m/${encodeURIComponent(messageId)}` : ''}`;
  return typeof location === 'undefined' ? hash : `${location.origin}${location.pathname}${hash}`;
}

/** The conversation a hash points at, and the message in links copied when messages had their own
 *  (`#/c/<conversation>/m/<message>`), or null when it isn't one of our links. */
export function parseLink(hash: string): { conversationId: string; messageId: string | null } | null {
  const m = /^#\/c\/([^/]+)(?:\/m\/([^/]+))?\/?$/.exec(hash);
  if (!m) return null;
  try { return { conversationId: decodeURIComponent(m[1]), messageId: m[2] ? decodeURIComponent(m[2]) : null }; } catch { return null; }
}

/** Opens what the URL's hash points at, then drops the hash so the same link works again. The jump is a normal place
 *  in the back / forward history. */
export async function followHash(): Promise<void> {
  const link = parseLink(location.hash);
  if (!link) return;
  history.replaceState(null, '', location.pathname + location.search);
  const s = useStore.getState();
  if (!s.conversations.some((c) => c.id === link.conversationId)) { useMenu.getState().showToast('That conversation no longer exists'); return; }
  // Conversation first, then the view, so Back goes straight to where the user was.
  await s.jumpToMessage(link.conversationId, link.messageId);
  useStore.setState({ agentPage: null });
  useStore.getState().setView('chat');
}
