// The preview of a channel's work (stage 58): the card under a message with a picture of the page and Open preview. The
// message only says which pages; whether they can be opened now is asked of the server (PreviewStatus), so a card in an
// old message always tells the truth.

export const PREVIEW_PAGES_MAX = 3;

/** One page of the work. `path` is its address without the host ("/", "/about.html"). `name` is what to call it in plain
 *  words; empty when the app added the card by itself, then the page's own title is used. */
export interface PreviewPage { name: string; path: string }

/** On the message the card belongs to. `server`: a launch.json configuration other than the first. */
export interface PreviewBlock { type: 'preview'; conversationId: string; pages: PreviewPage[]; server?: string }

/** preparing: being started or checked, the page can't be opened yet. running: it was loaded and can be opened. stopped:
 *  nothing runs (also after the app restarted). failed: it didn't open; `why` says so. waiting: the project's start command
 *  runs outside the agents' sandbox and agents can change it, so it waits for the user to allow it (`command`). */
export type PreviewState = 'preparing' | 'running' | 'stopped' | 'failed' | 'waiting';

export interface PreviewStatus {
  id: string;
  state: PreviewState;
  /** While preparing: packages are being installed, which can take a few minutes. */
  installing?: boolean;
  /** "http://localhost:5180", with no slash at the end. Kept when it stops: Start again uses the same address if it can. */
  url: string | null;
  /** In plain words, and the technical details folded under it. */
  why: string | null;
  detail: string | null;
  /** Per page address: the page's title, when its picture was taken (ms, null without one), or that it didn't open. */
  pages: Record<string, { title: string; picture: number | null; broken?: boolean }>;
  /** While waiting: exactly what the app would run, as the user is asked to allow it. */
  command?: string | null;
  /** While waiting: the project's command was allowed before, and has changed since. */
  changed?: boolean;
}

/** A channel has one preview per server, whichever message shows it. */
export const previewId = (b: Pick<PreviewBlock, 'conversationId' | 'server'>): string => (b.server ? `${b.conversationId}~${b.server}` : b.conversationId);

/** The card a message shows: its own, or the one on a task's result. */
export const previewOf = (m: { blocks: ReadonlyArray<{ type: string }> }): PreviewBlock | null =>
  (m.blocks.find((b) => b.type === 'preview') as PreviewBlock | undefined)
  ?? (m.blocks.find((b) => b.type === 'task_report') as { preview?: PreviewBlock } | undefined)?.preview ?? null;

export const stoppedPreview = (id: string): PreviewStatus => ({ id, state: 'stopped', url: null, why: null, detail: null, pages: {} });
