import { resolve, sep } from 'node:path';
import { real } from './linked.ts';
import { expandHome } from './paths.ts';

/** An agent can work in several channels at once (stage 49 lanes), and every one of its turns writes to the same notes
 *  folder; a project's turns share its team notes the same way. Claude's Edit and Write tools refuse to write over a
 *  file that changed since they read it, but that check and the write are not atomic across processes: two turns can
 *  both pass it and the second write drops the first one's line. Holding a lock per notes folder for the length of
 *  each write makes the check reliable: the second write then sees the change, re-reads, and adds its line. */
export class NotesLock {
  /** The last holder's promise per folder: a new holder waits for it. */
  private tails = new Map<string, Promise<void>>();
  /** Holder id → its release. */
  private held = new Map<string, () => void>();

  constructor(private readonly maxHoldMs = 60_000) {}

  /** Waits for the folder's lock, then holds it until release(holder), releaseAll(prefix), or maxHoldMs passes (a write
   *  that never reports back must not block the agent's other turns for good). */
  async acquire(key: string, holder: string): Promise<void> {
    if (this.held.has(holder)) return;
    const previous = this.tails.get(key) ?? Promise.resolve();
    let free!: () => void;
    const mine = new Promise<void>((r) => { free = r; });
    const tail = previous.then(() => mine);
    this.tails.set(key, tail);
    // Forgotten once nobody holds or waits behind it any more.
    void tail.then(() => { if (this.tails.get(key) === tail) this.tails.delete(key); });
    // Registered before waiting, so a release while queued (the turn ended) gives the place up as soon as it comes.
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      this.held.delete(holder);
      free();
    };
    this.held.set(holder, release);
    await previous;
    if (done) return;
    timer = setTimeout(release, this.maxHoldMs);
    timer.unref?.();
  }

  release(holder: string): void {
    this.held.get(holder)?.();
  }

  /** Releases every lock a turn holds or waits for (its holders all start with `prefix:`). */
  releaseAll(prefix: string): void {
    for (const holder of [...this.held.keys()]) if (holder.startsWith(`${prefix}:`)) this.release(holder);
  }

  /** True while someone holds or waits for the folder's lock (tests). */
  busy(key: string): boolean {
    return this.tails.has(key);
  }
}

/** The one lock every turn in this server shares. */
export const notesLock = new NotesLock();

/** The notes folder (one of `dirs`) a file is in, as its lock key, or null for any other file. */
export function notesFolderOf(file: string, dirs: string[], cwd = '/'): string | null {
  const path = real(resolve(cwd, expandHome(file)));
  for (const dir of dirs) {
    const root = real(resolve(dir));
    if (path === root || path.startsWith(root + sep)) return root;
  }
  return null;
}
