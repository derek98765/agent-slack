import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type Ref, type RefObject } from 'react';
import { AnimatePresence, motion, useIsPresent, type HTMLMotionProps } from 'motion/react';
import type { ConversationWithMembers } from 'shared';
import { DUR, EASE_IN, EASE_OUT, listItem, spring, variants } from '../motion.ts';
import Icon from './Icon.tsx';

/** Pieces shared by the sidebar's groups (HQ's and Projects') and Home's groups (stages 48 and 50). */

/** Around a sidebar list's rows (stage 36): a row that's added fades in and one that's removed fades out while the rows
 *  around it glide to their new place, so nothing jumps. Nothing moves on first load or when the list remounts
 *  (switching HQ | Projects, a group folding open). A removed row leaves the flow at once (`popLayout`), so the element
 *  around the rows must be positioned (`relative`). */
export function RowPresence({ children }: { children: React.ReactNode }) {
  return <AnimatePresence initial={false} mode="popLayout">{children}</AnimatePresence>;
}

const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/** When a row that holds the focus is removed, the focus goes to the next row in its list, else the one before, else
 *  the nearest row or group head above it in the sidebar. */
function handFocusOn(el: HTMLElement) {
  if (!el.contains(document.activeElement)) return;
  const staying = (n: Element) => n !== el && !el.contains(n) && !n.closest('[data-motion-pop-id]');
  const peers = [...(el.parentElement?.children ?? [])].filter((n) => n.hasAttribute('data-list-item') && staying(n));
  const peer = peers.find((n) => before(el, n)) ?? peers.reverse().find((n) => before(n, el));
  const above = () => [...(el.closest('nav') ?? document).querySelectorAll<HTMLElement>('button.sb-item, button.sb-section-toggle')]
    .filter((b) => staying(b) && before(b, el)).pop();
  (peer?.querySelector<HTMLElement>('button') ?? above())?.focus();
}

/** One row (or project group) of a `RowPresence` list: fades in with `listItem` when it's added, fades out when it's
 *  removed, and glides (`layout`, `spring`) when the rows around it come or go. Pass `layoutDependency` to glide only
 *  when it changes (the dragged lists: not while the drop line moves, nor on a drop, which lands at once). */
export function ListItem({ ref, children, ...props }: HTMLMotionProps<'div'> & { ref?: Ref<HTMLDivElement> }) {
  const own = useRef<HTMLDivElement | null>(null);
  const present = useIsPresent();
  const leaving = useRef(false);
  leaving.current = !present;
  const setRef = useCallback((n: HTMLDivElement | null) => {
    own.current = n;
    if (typeof ref === 'function') ref(n);
    else if (ref) (ref as RefObject<HTMLDivElement | null>).current = n;
  }, [ref]);
  useEffect(() => { if (!present && own.current) handFocusOn(own.current); }, [present]);
  // The focus may come back to the row while it fades (a dialog opened from its menu closing): hand it on again
  // just before the row goes.
  useLayoutEffect(() => {
    const node = own.current;
    return () => { if (leaving.current && node) handFocusOn(node); };
  }, []);
  return (
    <motion.div data-list-item ref={setRef} layout="position" transition={spring} {...variants(listItem)} {...props}>
      {children}
    </motion.div>
  );
}

/** Rows that fold open and shut instead of jumping. */
export function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div key="rows" style={{ overflow: 'hidden' }}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1, transition: { duration: DUR.slow, ease: EASE_OUT }, transitionEnd: { overflow: 'visible' } }}
          exit={{ height: 0, opacity: 0, overflow: 'hidden', transition: { duration: DUR.base, ease: EASE_IN } }}>
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** A group's icon, which turns into a chevron (down while open, right while closed) when its row is hovered or focused, like Slack. */
export function FoldMark({ icon, open, size = 16 }: { icon: React.ReactNode; open: boolean; size?: number }) {
  return (
    <span className="sb-mark" style={{ width: size, height: size }} aria-hidden="true">
      <span className="sb-mark-icon">{icon}</span>
      <span className="sb-mark-chev"><Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} /></span>
    </span>
  );
}

export const count = (n: number) => (n > 99 ? '99+' : n);

/** A channel row's one mark on the right (stage 47): what needs you (red), else the working dot, else the unread count. */
export function ChannelEnd({ live, needs, unread }: { live: boolean; needs: number; unread: number }) {
  if (needs > 0) return <span key={needs} className="sb-badge ml-auto" aria-label={`${needs} need you`}>{count(needs)}</span>;
  if (live) return <span className="sb-live ml-auto shrink-0" role="img" aria-label="An agent is working" />;
  if (unread > 0) return <span className="sb-count ml-auto shrink-0 text-xs" aria-label={`${unread} unread`}>{count(unread)}</span>;
  return null;
}

/** A closed project's row: a working dot when an agent is busy in any of its channels, and how many unread and
 *  needs-you items it holds (red when something needs you). */
export function ProjectEnd({ live, needs, unread }: { live: boolean; needs: number; unread: number }) {
  const n = needs + unread;
  if (!live && !n) return null;
  return (
    <span className="sb-project-end ml-auto flex items-center gap-1.5 shrink-0">
      {live && <span className="sb-live" role="img" aria-label="An agent is working" />}
      {n > 0 && (needs > 0
        ? <span key={n} className="sb-badge" aria-label={`${n} unread or need you`}>{count(n)}</span>
        : <span className="sb-count text-xs" aria-label={`${n} unread`}>{count(n)}</span>)}
    </span>
  );
}

/** The icon before a channel's name: # for a discussion (and a project's #general), a branch for a work channel. */
export function ChannelIcon({ c, size = 14 }: { c: ConversationWithMembers; size?: number }) {
  return <span className="sb-icon opacity-70" aria-hidden><Icon name={c.taskId ? 'branch' : 'hash'} size={size} /></span>;
}

/** A lane tag's look (stage 49): its words, an icon for where it stands, the pill's tone and the tooltip. */
export function laneLook(lane: NonNullable<ConversationWithMembers['lane']>): { text: string; icon: 'check' | 'merge' | 'x' | null; tone: '' | 'success'; tip: string } {
  const name = `Lane ${lane.n} of ${lane.of}`;
  const original = lane.n === 1;
  switch (lane.status) {
    case 'waiting': return { text: `${name} · waits`, icon: null, tone: '', tip: `${name}: runs alone, once the other lanes have finished` };
    case 'finished': return { text: name, icon: 'check', tone: '', tip: original ? `${name}: finished; the other lanes merge into its branch` : `${name}: finished, waiting for the merge` };
    case 'merged': return { text: name, icon: 'merge', tone: 'success', tip: `${name}: merged into lane 1's branch` };
    case 'skipped': return { text: name, icon: 'x', tone: '', tip: `${name}: not merged (the report in lane 1 says why)` };
    default: return { text: name, icon: null, tone: '', tip: original ? `${name}: the original; the other lanes merge into its branch` : `${name}: works on its items beside the other lanes` };
  }
}

/** "Lane 2 of 3" on a lane channel's thread row and task card (stage 49), or nothing outside a lane run. */
export function LaneTag({ c }: { c: Pick<ConversationWithMembers, 'lane'> | undefined }) {
  if (!c?.lane) return null;
  const look = laneLook(c.lane);
  return (
    <span className={`pill square shrink-0 ${look.tone}`} data-tip={look.tip} data-lane-tag>
      {look.icon && <Icon name={look.icon} size={12} />}<span className="truncate">{look.text}</span>
    </span>
  );
}

/** Where in a list the pointer is: the number of other draggable rows whose middle is above it. */
function dropIndex(e: DragEvent<HTMLElement>, attr: 'convId' | 'wsId', dragId: string): number {
  const sel = attr === 'convId' ? '[data-conv-id]' : '[data-ws-id]';
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(sel)].filter((el) => el.dataset[attr] !== dragId);
  const i = rows.findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
  return i === -1 ? rows.length : i;
}

/** Drag-to-reorder with the task board's native drag events: the sidebar's Starred and DMs (stage 37), and the
 *  projects (stage 47, on the Projects page since stage 48). A row only drops into its own list; the drop line shows
 *  where it lands (`onDark` on the purple sidebar). Mouse only for now. */
export function useDrag<T extends { id: string }>(attr: 'convId' | 'wsId', keyOf: (item: T) => string | null, move: (id: string, index: number) => Promise<void>, onDark = true) {
  const [drag, setDrag] = useState<{ id: string; key: string } | null>(null);
  const [drop, setDrop] = useState<{ key: string; index: number } | null>(null);
  const end = () => { setDrag(null); setDrop(null); };
  const dataAttr = attr === 'convId' ? 'data-conv-id' : 'data-ws-id';
  const line = `drop-line${onDark ? ' on-dark' : ''}`;
  /** Props for a draggable row. */
  const row = (item: T) => ({
    draggable: true,
    [dataAttr]: item.id,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      const key = keyOf(item);
      if (!key) return;
      e.stopPropagation();
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', item.id);
      setDrag({ id: item.id, key });
    },
    onDragEnd: end,
  });
  /** Props for the element around a list's rows. */
  const zone = (key: string) => ({
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (drag?.key !== key) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDrop({ key, index: dropIndex(e, attr, drag.id) });
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop((d) => (d?.key === key ? null : d));
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (drag?.key !== key) return;
      e.preventDefault();
      if (drop?.key === key) void move(drag.id, drop.index);
      end();
    },
  });
  /** The rows of a list with the drop line where the dragged row would land. Rows fade in and out as they're added
   *  and removed (`RowPresence`); the others glide only then, so the drop line and a drop work as before. Put them
   *  in a `relative` element. `also`: anything else that should make them glide when it changes (a project's threads). */
  const rows = (list: T[], key: string, render: (item: T) => React.ReactNode, also = '') => {
    const at = drop?.key === key ? drop.index : -1;
    const shown = list.filter((c) => c.id !== drag?.id);
    const members = `${list.map((c) => c.id).sort().join(' ')}|${also}`;
    return (
      <>
        <RowPresence>
          {list.map((c) => (
            <ListItem key={c.id} layoutDependency={members}>
              {c.id !== drag?.id && shown.indexOf(c) === at && <div className={line} />}
              {render(c)}
            </ListItem>
          ))}
        </RowPresence>
        {at === shown.length && <div className={line} />}
      </>
    );
  };
  return { dragId: drag?.id ?? null, row, zone, rows };
}
