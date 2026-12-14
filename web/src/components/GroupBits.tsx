import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type Ref, type RefObject } from 'react';
import { AnimatePresence, motion, PresenceContext, useIsPresent, useMotionValue, useReducedMotion, useTransform, type HTMLMotionProps, type Variants } from 'motion/react';
import type { ConversationWithMembers } from 'shared';
import { DUR, EASE_IN, EASE_OUT, spring, variants } from '../motion.ts';
import Icon from './Icon.tsx';

/** Pieces shared by the sidebar's two lists, Chat and Work (stages 48, 50 and 56). */

/** A sidebar row coming or going (stage 36). Its box grows from its top edge (`scaleY`, `originY: 0`) on the same
 *  spring the rows below glide on, so its bottom edge and their top edge move together and no row is ever drawn over
 *  another. Its content shows only near full height (`useGrow`: opacity follows the scale over its last 12%), so text
 *  is never seen squashed: the gap opens, then the row fades in; a removed row fades out as it starts to shrink. */
// The rows below start gliding a frame or two after a new row mounts (their layout is measured after the render), so
// the new row starts growing a moment later: the gap opens first, and its edge never runs into theirs.
const growing = { ...spring, delay: DUR.fast / 2 };
const rowGrow: Variants = {
  initial: { scaleY: 0 },
  animate: { scaleY: 1, transition: { scaleY: growing } },
  exit: { scaleY: 0, transition: { scaleY: spring } },
};
/** For what takes a removed row's place (an empty list's hint, the Starred group): it grows the same way, and goes
 *  at once, so the row arriving in its place never shows over it. */
const rowGrowLate: Variants = { ...rowGrow, exit: { scaleY: 0, transition: { duration: 0 } } };

/** Under reduced motion the scale and the glide jump, so a row fades in instead; one that goes is gone at once. */
const rowFade: Variants = {
  initial: { opacity: 0, scaleY: 0 },
  animate: { opacity: 1, scaleY: 1, transition: { opacity: { duration: DUR.base, ease: EASE_OUT } } },
  exit: { opacity: 0, scaleY: 0, transition: { duration: 0 } },
};

/** From which height (a share of the full one) a growing row starts to show, and when it's fully shown. */
const SHOWN_FROM = [0.88, 1];

/** The motion props of a sidebar row, group or section that comes and goes (`late`: one taking a removed row's
 *  place). Rows there at first (`initial={false}`) start full and shown. */
export function useGrow(late = false) {
  const presence = useContext(PresenceContext);
  const reduce = useReducedMotion();
  const scaleY = useMotionValue(presence?.initial === false ? 1 : 0);
  const opacity = useTransform(scaleY, SHOWN_FROM, [0, 1]);
  return reduce
    ? { ...variants(rowFade), style: { originY: 0 } }
    : { ...variants(late ? rowGrowLate : rowGrow), style: { originY: 0, scaleY, opacity } };
}

/** Around a sidebar list's rows (stage 36): a row that's added grows in and one that's removed shrinks out (`rowGrow`)
 *  while the rows around it glide to their new place, so nothing jumps. Nothing moves on first load or when the list
 *  remounts (switching Chat | Work, a group folding open). A removed row leaves the flow at once (`popLayout`), so
 *  the element around the rows must be positioned (`relative`). */
export function RowPresence({ children }: { children: React.ReactNode }) {
  return <AnimatePresence initial={false} mode="popLayout">{children}</AnimatePresence>;
}

const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/** When a row that holds the focus is removed, the focus goes to the next row in its list, else the one before, else
 *  the nearest row or group head above it in the sidebar. Never to a list's hint (`data-list-hint`), which is still
 *  hidden while it takes the last row's place: the group head above gets it instead. */
function handFocusOn(el: HTMLElement) {
  if (!el.contains(document.activeElement)) return;
  const staying = (n: Element) => n !== el && !el.contains(n) && !n.closest('[data-motion-pop-id]');
  const peers = [...(el.parentElement?.children ?? [])].filter((n) => n.hasAttribute('data-list-item') && !n.hasAttribute('data-list-hint') && staying(n));
  const peer = peers.find((n) => before(el, n)) ?? peers.reverse().find((n) => before(n, el));
  const above = () => [...(el.closest('nav') ?? document).querySelectorAll<HTMLElement>('button.sb-item, button.sb-section-toggle')]
    .filter((b) => staying(b) && before(b, el)).pop();
  (peer?.querySelector<HTMLElement>('button') ?? above())?.focus();
}

/** What makes the sidebar's rows, groups and sections glide (stage 36): which conversations and projects there are,
 *  and which channels are starred. Every one of them measures when it changes, all together: one that didn't would be
 *  drawn at its old place while a section around it glides. A drag's drop line and a drop change none of it, so they
 *  set nothing moving (a drop lands at once). */
export const LayoutKey = createContext('');

/** The `layoutDependency` for a sidebar motion element: the sidebar's `LayoutKey`, plus `own` (a list's order, for the
 *  lists that reorder themselves by activity). */
export function useLayoutKey(own = '') {
  return `${useContext(LayoutKey)}|${own}`;
}

/** One row (or project group) of a `RowPresence` list: grows in when it's added and shrinks out when it's removed
 *  (`rowGrow`; `late` for a list's hint: `rowGrowLate`), and glides (`layout`, `spring`) when the rows around it come
 *  or go (`LayoutKey`). `order`: its list's order, when the list reorders itself and the rows should glide then too. */
export function ListItem({ ref, children, late = false, order = '', style, ...props }: Omit<HTMLMotionProps<'div'>, 'layoutDependency'> & { ref?: Ref<HTMLDivElement>; late?: boolean; order?: string }) {
  const layoutDependency = useLayoutKey(order);
  const grow = useGrow(late);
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
    <motion.div data-list-item {...(late ? { 'data-list-hint': true } : {})} ref={setRef} layout="position" layoutDependency={layoutDependency}
      transition={spring} {...grow} style={{ ...grow.style, ...style }} {...props}>
      {children}
    </motion.div>
  );
}

const foldRows: Variants = {
  shut: { height: 0, opacity: 0 },
  open: { height: 'auto', opacity: 1, transition: { duration: DUR.slow, ease: EASE_OUT } },
  leaving: { height: 0, opacity: 0, transition: { duration: DUR.base, ease: EASE_IN } },
};

/** A fold's rows: clipped while they open or shut, `overflow: visible` once open. A `transitionEnd` often never ran
 *  after a fold reopened, so `overflow: hidden` stayed and the group was 4px taller (stage 36 QA). So it's set here:
 *  hidden when the rows start to leave, visible when they have opened. Not on every animation start: one can start
 *  after the opening with no end to follow. Rows shown at once (first load) start unclipped. */
function FoldRows({ animated, children }: { animated: boolean; children: React.ReactNode }) {
  const overflow = useMotionValue(animated ? 'hidden' : 'visible');
  const present = useIsPresent();
  useLayoutEffect(() => { if (!present) overflow.set('hidden'); }, [present, overflow]);
  return (
    <motion.div variants={foldRows} initial="shut" animate="open" exit="leaving" style={{ overflow }}
      onAnimationComplete={(name) => { if (name === 'open') overflow.set('visible'); }}>
      {children}
    </motion.div>
  );
}

/** Rows that fold open and shut instead of jumping. */
export function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  // Open on the first render: shown at once (`initial={false}`), so not clipped.
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; }, []);
  return (
    <AnimatePresence initial={false}>
      {open && <FoldRows key="rows" animated={mounted.current}>{children}</FoldRows>}
    </AnimatePresence>
  );
}

/** A group's icon, which turns into a chevron (down while open, right while closed) when its row is hovered or focused, like Slack. */
export function FoldMark({ icon, open, size = 14 }: { icon: React.ReactNode; open: boolean; size?: number }) {
  return (
    <span className="sb-mark" style={{ width: size, height: size }} aria-hidden="true">
      <span className="sb-mark-icon">{icon}</span>
      <span className="sb-mark-chev"><Icon name={open ? 'chevron-down' : 'chevron-right'} size={13} /></span>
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
export function ChannelIcon({ c, size = 13 }: { c: ConversationWithMembers; size?: number }) {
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
  if (!c?.lane || c.lane.of < 2) return null; // a TODO run in one lane has nothing to tell apart
  const look = laneLook(c.lane);
  return (
    <span className={`pill square shrink-0 ${look.tone}`} data-tip={look.tip} data-lane-tag>
      {look.icon && <Icon name={look.icon} size={11} />}<span className="truncate">{look.text}</span>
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
 *  projects (stage 47, in the Work list). A row only drops into its own list; the drop line shows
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
  /** The rows of a list with the drop line where the dragged row would land. Rows grow in and out as they're added
   *  and removed (`RowPresence`); the others glide only then (`LayoutKey`), so the drop line and a drop work as
   *  before. Put them in a `relative` element. */
  const rows = (list: T[], key: string, render: (item: T) => React.ReactNode) => {
    const at = drop?.key === key ? drop.index : -1;
    const shown = list.filter((c) => c.id !== drag?.id);
    return (
      <>
        <RowPresence>
          {list.map((c) => (
            <ListItem key={c.id}>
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
