import { create } from 'zustand';
import type { PreviewPage, PreviewState, PreviewStatus } from 'shared';
import { api } from './api.ts';
import { serverEventListeners } from './store.ts';

/** What every preview on screen is doing now (stage 58). A message only says which pages it shows; this is asked of the
 *  server and kept up to date, so a card in an old message never says Running about something that stopped. */
interface PreviewStore {
  byId: Record<string, PreviewStatus>;
  /** Asks the server, unless news came in while it answered. */
  load: (id: string) => Promise<void>;
  put: (status: PreviewStatus) => void;
}

export const usePreviews = create<PreviewStore>((set, get) => ({
  byId: {},
  load: async (id) => {
    const known = get().byId[id];
    try {
      const status = await api.preview(id);
      if (get().byId[id] === known) get().put(status);
    } catch { /* the card keeps what it knew, or its placeholder */ }
  },
  put: (status) => set((s) => ({ byId: { ...s.byId, [status.id]: status } })),
}));

serverEventListeners.add((e) => {
  if (e.type === 'preview.changed') usePreviews.getState().put(e.preview);
  // Sent when the connection opens: anything may have changed while it was gone.
  else if (e.type === 'turn.snapshot') for (const id of Object.keys(usePreviews.getState().byId)) void usePreviews.getState().load(id);
});

export const PREVIEW_LABEL: Record<PreviewState, string> = { preparing: 'Getting ready', running: 'Running', stopped: 'Stopped', failed: "Didn't open", waiting: 'Waiting for you' };

const readable = (path: string) => { try { return decodeURI(path); } catch { return path; } };

/** What a page is called: the Manager's name for it, else the page's own title. */
export const previewName = (page: PreviewPage, status: PreviewStatus | undefined): string =>
  page.name || status?.pages[page.path]?.title || (page.path === '/' ? 'Home page' : readable(page.path).replace(/^\/|\/$/g, ''));

/** "localhost:5180/about.html", as it reads in the browser; without the slash of a home page. */
export const previewAddress = (url: string, path: string): string => `${url.replace(/^https?:\/\//, '')}${path === '/' ? '' : path}`;

export const pictureUrl = (id: string, path: string, taken: number): string => `/api/previews/${encodeURIComponent(id)}/picture?page=${encodeURIComponent(path)}&v=${taken}`;
