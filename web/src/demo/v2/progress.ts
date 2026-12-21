import type { SetupDraft } from 'shared';
import type { SetupViewV2 } from '../../motion.ts';

/** Where the user got to, kept for this tab so a reload with ?resume carries on there. The real app would save it on
 *  the server. */
export interface Progress {
  view: SetupViewV2;
  draft?: SetupDraft;
  /** Providers this demo has "signed in". */
  signedIn?: string[];
}

const KEY = 'demo-v2.progress';

export function readProgress(): Progress | null {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Progress | null; } catch { return null; }
}
export function saveProgress(change: Partial<Progress>): void {
  sessionStorage.setItem(KEY, JSON.stringify({ view: 'welcome', ...readProgress(), ...change }));
}
export const clearProgress = () => sessionStorage.removeItem(KEY);
