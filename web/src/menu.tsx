import { Button } from './components/ui/Controls.tsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { AnimatePresence, motion } from 'motion/react';
import { toast as toastMotion, variants } from './motion.ts';
import Icon from './components/Icon.tsx';
import { errText, tell } from './dialog.tsx';

/** One row of a menu. `submenu` opens to the side ("Move to →"); `danger` is red; `checked` marks the current choice; `hint` explains it;
 *  `icon` is an Icon name shown before the label (optional, like Slack's menus, where not every row has one). */
export interface MenuAction {
  label: string;
  icon?: string;
  onSelect?: () => unknown;
  submenu?: MenuItem[];
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  /** `checked` is an on/off toggle of its own (a checkbox row), not the current one of several choices (a radio row). */
  toggle?: boolean;
  /** A short line under the label saying what the option does. */
  hint?: string;
  /** Shows a warning icon and warning color on the hint. */
  warningHint?: boolean;
  /** Draws a checkbox, empty or ticked, in place of the check mark. */
  box?: boolean;
  /** A small picture before the label, such as a project's logo. */
  media?: React.ReactNode;
  /** A short pill at the row's end, such as "Recommended". */
  tag?: string;
  /** The row's action, shown as a text button on the right. */
  actionLabel?: string;
  /** Picking it leaves the menu open: `onSelect` reopens it with the rows' new state. */
  keepOpen?: boolean;
}
export type MenuItem = MenuAction | 'sep';
/** What menu builders return: `false` / `null` / `''` entries are dropped, so optional items can be written inline. */
export type MenuSpec = (MenuItem | false | null | undefined | '')[];

/** Drops the falsy entries and any separator that is first, last or next to another one. */
export function cleanItems(spec: MenuSpec): MenuItem[] {
  const out: MenuItem[] = [];
  for (const it of spec) {
    if (!it) continue;
    if (it === 'sep' && (out.length === 0 || out[out.length - 1] === 'sep')) continue;
    out.push(it);
  }
  while (out[out.length - 1] === 'sep') out.pop();
  return out;
}

interface OpenMenu {
  x: number; y: number; items: MenuItem[]; /** Opened from a ⋯ button: x/y is its bottom-left. */ fromButton: boolean;
  /** A `Select`'s popup: at least as wide as the trigger, so it reads as its dropdown rather than a context menu. */
  minWidth?: number;
  /** Opens upward, its bottom at `y` (a control just above the message box), or down from `below` when there's no room. */
  above?: { below: number };
  /** Aligns the project name, icon, and trailing controls on the first line. */
  projectPicker?: boolean;
  /** A roomier menu, for a short list of things with pictures (the project filter). */
  roomy?: boolean;
  /** What it was opened from: a scroll moves the menu off it only when the scrolled box holds it. */
  anchor?: Element | null;
  /** The button that opened it: clicking that again closes it. Not set for a right-click menu. */
  trigger?: Element | null;
  /** Opened under a control: where its bottom goes when it flips up for lack of room, above the control rather than
   *  over it. */
  flipY?: number;
  /** The tallest it gets before it scrolls, in px. */
  maxHeight?: number;
}
/** A button in a toast, such as Undo. A toast with one stays up longer, and the pointer pausing on it keeps it up. */
export interface ToastAction { label: string; run: () => void | Promise<void> }
interface MenuState {
  menu: OpenMenu | null;
  toast: string | null;
  toastAction: ToastAction | null;
  close: () => void;
  showToast: (text: string, action?: ToastAction) => void;
  holdToast: (held: boolean) => void;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
const TOAST_MS = 1600;
const ACTION_TOAST_MS = 6000;
export const useMenu = create<MenuState>((set, get) => ({
  menu: null,
  toast: null,
  toastAction: null,
  close: () => set({ menu: null }),
  showToast: (toast, action) => {
    set({ toast, toastAction: action ?? null });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => set({ toast: null, toastAction: null }), action ? ACTION_TOAST_MS : TOAST_MS);
  },
  holdToast: (held) => {
    clearTimeout(toastTimer);
    if (!held && get().toast) toastTimer = setTimeout(() => set({ toast: null, toastAction: null }), TOAST_MS);
  },
}));

/** The browser's own menu stays in text boxes, so spell-check and paste keep working. */
function isTextField(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el?.closest?.('input, textarea, select, [contenteditable="true"]');
}

/** Opens a menu at the pointer for a right-click. Does nothing in a text box, or when the spec comes out empty. */
export function openMenuAt(e: React.MouseEvent | MouseEvent, spec: MenuSpec): void {
  if (isTextField(e.target)) return;
  const items = cleanItems(spec);
  if (!items.length) return;
  e.preventDefault();
  e.stopPropagation();
  useMenu.setState({ menu: { x: e.clientX, y: e.clientY, items, fromButton: false, anchor: e.target instanceof Element ? e.target : null,
    trigger: e.type === 'click' && e.currentTarget instanceof Element ? e.currentTarget : null } });
}

/** Opens a menu under a ⋯ button. */
export function openMenuUnder(el: HTMLElement, spec: MenuSpec): void {
  const items = cleanItems(spec);
  if (!items.length) return;
  const r = el.getBoundingClientRect();
  useMenu.setState({ menu: { x: r.right, y: r.bottom + 4, flipY: r.top - 4, items, fromButton: true, anchor: el, trigger: el } });
}

/** Opens a `Select`'s dropdown under its trigger, left-aligned and at least as wide as it (unlike a ⋯ menu, which
 *  hugs its own content and lines up with the button's right edge). */
export function openSelectMenu(el: HTMLElement, spec: MenuSpec, roomy = false): void {
  const items = cleanItems(spec);
  if (!items.length) return;
  const r = el.getBoundingClientRect();
  // A roomy list shows 8½ of its 36px rows, the half one saying there's more to scroll to.
  useMenu.setState({ menu: { x: r.left, y: r.bottom + 4, flipY: r.top - 4, items, fromButton: false, minWidth: roomy ? Math.max(240, r.width) : r.width, roomy, anchor: el, trigger: el, maxHeight: roomy ? 36 * 8.5 + 6 : undefined } });
}

/** Opens a dropdown above its trigger, left-aligned and at least as wide as it: for a control near the window's bottom,
 *  such as a DM's project chip over the message box. */
export function openMenuAbove(el: HTMLElement, spec: MenuSpec, { projectPicker = false } = {}): void {
  const items = cleanItems(spec);
  if (!items.length) return;
  const r = el.getBoundingClientRect();
  useMenu.setState({ menu: { x: r.left, y: r.top - 4, items, fromButton: false, minWidth: r.width, above: { below: r.bottom + 4 }, anchor: el, trigger: el, projectPicker } });
}

/** The ⋯ that shows on hover. It never triggers the row it sits on. */
export function MoreButton({ items, label = 'More actions', className = '' }: { items: () => MenuSpec; label?: string; className?: string }) {
  return (
    <Button appearance="plain" type="button" className={`more-btn ${className}`} aria-label={label} data-tip={label} aria-haspopup="menu"
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); openMenuUnder(e.currentTarget, items()); }}
      onMouseDown={(e) => e.stopPropagation()}>
      <Icon name="more" size={14} />
    </Button>
  );
}

/** Copies text and says so. */
export async function copyText(text: string, what = 'Copied'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  useMenu.getState().showToast(what);
}

const actionable = (it: MenuItem): it is MenuAction => it !== 'sep' && !it.disabled;

/** Keeps a box inside the window, 7px from the edges. `flipX` is where to go instead when the box doesn't fit on the right.
 *  It grows from the corner it opened at: `right` when its right edge is the fixed one. Downward from `y` if it fits,
 *  else upward to end at `flipY` (the top of the control it was opened from, so it doesn't cover it); if it fits
 *  neither way, it takes the roomier side and scrolls. `cap` is the tallest it may be before it scrolls anyway. */
function place(el: HTMLElement, x: number, y: number, flipX: number, right = false, flipY = y, cap = Infinity): React.CSSProperties {
  // Not getBoundingClientRect: the box is already at the first, smaller frame of its opening animation.
  const w = el.offsetWidth, h = Math.min(el.scrollHeight, cap);
  if (right) x -= w;
  const W = window.innerWidth, H = window.innerHeight;
  let left = x + w > W - 7 ? flipX - w : x;
  left = Math.max(7, Math.min(left, W - w - 7));
  const below = H - 7 - y, above = flipY - 7;
  const down = h <= below || (h > above && below >= above);
  const room = down ? below : above;
  const top = down ? y : Math.max(7, flipY - h);
  const transformOrigin = `${down ? 'top' : 'bottom'} ${right || x + w > W - 7 ? 'right' : 'left'}`;
  const most = Math.min(room, cap);
  return el.scrollHeight > most ? { left, top, transformOrigin, maxHeight: most, overflowY: 'auto' } : { left, top, transformOrigin };
}

/** Like `place`, but upward from `y`; down from `below` when it doesn't fit above. */
function placeAbove(el: HTMLElement, x: number, y: number, below: number): React.CSSProperties {
  const w = el.offsetWidth, h = el.offsetHeight;
  const W = window.innerWidth, H = window.innerHeight;
  const left = Math.max(7, Math.min(x, W - w - 7));
  const up = y - h >= 7;
  const top = up ? y - h : Math.max(7, Math.min(below, H - h - 7));
  return { left, top, transformOrigin: `${up ? 'bottom' : 'top'} left` };
}

function List({ items, active, onHover, onPick, subOpen, listRef, style, label, onEnter, roomy, projectPicker }: {
  items: MenuItem[]; active: number; onHover: (i: number) => void; onPick: (i: number) => void; subOpen: number;
  listRef: React.RefObject<HTMLDivElement | null>; style: React.CSSProperties; label: string; onEnter?: () => void; roomy?: boolean; projectPicker?: boolean;
}) {
  const acts = items.filter((it): it is MenuAction => it !== 'sep');
  const hasIcons = acts.some((it) => it.icon);
  // The check column is only there for lists that mark a choice (or have no icons, to keep the text off the edge).
  const hasChecks = !projectPicker && (!hasIcons || acts.some((it) => it.checked !== undefined));
  return (
    <div ref={listRef} className={`ctx-menu ${hasIcons ? 'with-icons' : ''} ${roomy ? 'roomy' : ''} ${projectPicker ? 'project-picker' : ''}`} role="menu" tabIndex={-1} aria-label={label} style={style} onContextMenu={(e) => e.preventDefault()} onMouseEnter={onEnter}>
      {items.map((it, i) => it === 'sep'
        ? <div key={i} className="ctx-sep" role="separator" />
        : (
          <Button appearance="plain" key={i} type="button" role={it.checked === undefined ? 'menuitem' : it.toggle ? 'menuitemcheckbox' : 'menuitemradio'} aria-checked={it.checked !== undefined ? !!it.checked : undefined} data-index={i} disabled={it.disabled} aria-haspopup={it.submenu ? 'menu' : undefined} aria-expanded={it.submenu ? subOpen === i : undefined}
            className={`ctx-item ${active === i ? 'active' : ''} ${it.danger ? 'danger' : ''}`}
            onMouseEnter={() => onHover(i)} onClick={() => onPick(i)}>
            {hasChecks && (it.box
              ? <span className="checkbox" aria-hidden><span className={`checkbox-box ${it.checked ? 'on' : ''}`}><svg className="checkbox-tick" viewBox="0 0 12 12" focusable="false"><path d="M2.6 6.4 5 8.8 9.6 3.6" pathLength={1} /></svg></span></span>
              : <span className="ctx-check">{it.checked ? <Icon name="check" size={13} /> : null}</span>)}
            {it.media}
            {hasIcons && <span className="ctx-icon">{it.icon ? <Icon name={it.icon} size={14} /> : null}</span>}
            {it.hint
              ? <span className="ctx-text">
                  <span className="truncate">{it.label}</span>
                  <span className={it.warningHint ? 'ctx-warning' : 'ctx-hint'}>
                    {it.warningHint && <Icon name="warning" size={12} />}{it.hint}
                  </span>
                </span>
              : <span className="truncate">{it.label}</span>}
            {it.tag && <span className="ctx-tag">{it.tag}</span>}
            {((projectPicker && it.checked) || it.actionLabel) && (
              <span className="ctx-row-actions">
                {projectPicker && it.checked && <Icon name="check" size={14} className="ctx-selection" />}
                {it.actionLabel && <span className="ctx-action-label">{it.actionLabel}</span>}
              </span>
            )}
            {it.submenu && <span className="ml-auto pl-3"><Icon name="chevron-right" size={12} /></span>}
          </Button>
        ))}
    </div>
  );
}

/** The one menu of the app, rendered once at the root. Esc, a click outside or on the button that opened it, scrolling or resizing closes it;
 *  arrow keys move, → / ← open and close a submenu, Enter picks. */
export function ContextMenu() {
  const menu = useMenu((s) => s.menu);
  const toast = useMenu((s) => s.toast);
  const action = useMenu((s) => s.toastAction);
  const hold = useMenu((s) => s.holdToast);
  const run = () => {
    if (!action) return;
    useMenu.setState({ toast: null, toastAction: null });
    void Promise.resolve(action.run()).catch((e) => tell(errText(e)));
  };
  return (
    <>
      {menu && <OpenContextMenu key={`${menu.x}:${menu.y}:${menu.items.length}`} menu={menu} />}
      <AnimatePresence>
        {toast && (
          <motion.div key="toast" className={`ctx-toast ${action ? 'has-action' : ''}`} role="status" style={{ x: '-50%' }} {...variants(toastMotion)}
            onPointerEnter={action ? () => hold(true) : undefined} onPointerLeave={action ? () => hold(false) : undefined}>
            {toast}
            {action && <Button appearance="plain" type="button" className="ctx-toast-action" onClick={run}
              onFocus={() => hold(true)} onBlur={() => hold(false)}>{action.label}</Button>}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function OpenContextMenu({ menu }: { menu: OpenMenu }) {
  const close = useMenu((s) => s.close);
  const rootRef = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  const [subPos, setSubPos] = useState<React.CSSProperties | null>(null);
  const [active, setActive] = useState(-1);
  const [subOpen, setSubOpen] = useState(-1);
  const [subActive, setSubActive] = useState(-1);
  const { items } = menu;
  // While a submenu is open, hovering another row switches only after a short pause, so a diagonal move toward the
  // submenu that crosses a row doesn't close it. Reaching the submenu cancels the switch.
  const switchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(switchTimer.current), []);
  const hoverRoot = (i: number) => {
    clearTimeout(switchTimer.current);
    const apply = () => { setActive(i); const it = items[i]; if (it !== 'sep' && it.submenu && !it.disabled) { setSubOpen(i); setSubActive(-1); } else setSubOpen(-1); };
    if (subOpen >= 0 && i !== subOpen) switchTimer.current = setTimeout(apply, 300);
    else apply();
  };
  const sub = subOpen >= 0 ? (items[subOpen] as MenuAction).submenu ?? [] : [];

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    // A ⋯ menu lines up its right edge with the button; a right-click menu opens to the right of the pointer.
    setPos(menu.above ? placeAbove(el, menu.x, menu.y, menu.above.below) : place(el, menu.x, menu.y, menu.x, menu.fromButton, menu.flipY, menu.maxHeight));
    el.focus();
  }, [menu]);
  // In a list that scrolls, the row the arrow keys reach comes into view.
  useEffect(() => {
    if (active >= 0) rootRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  useLayoutEffect(() => {
    if (subOpen < 0) { setSubPos(null); return; }
    const row = rootRef.current?.querySelector<HTMLElement>(`[data-index="${subOpen}"]`);
    const el = subRef.current;
    if (!row || !el) return;
    const r = row.getBoundingClientRect();
    setSubPos(place(el, r.right + 2, r.top - 5, r.left - 2));
  }, [subOpen]);

  const pick = (list: MenuItem[], i: number, isRoot: boolean) => {
    const it = list[i];
    if (!it || !actionable(it)) return;
    if (it.submenu) { if (isRoot) { setSubOpen(i); setSubActive(-1); } return; }
    if (it.keepOpen) { it.onSelect?.(); return; }
    close();
    // After the menu is gone, so a dialog it opens doesn't sit on top of it.
    setTimeout(() => {
      try {
        const r = it.onSelect?.();
        if (r instanceof Promise) r.catch((e: unknown) => void tell(errText(e)));
      } catch (e) { void tell(errText(e)); }
    }, 0);
  };

  useEffect(() => {
    const step = (list: MenuItem[], from: number, dir: 1 | -1) => {
      for (let n = 1; n <= list.length; n++) {
        const i = (from + dir * n + list.length * 2) % list.length;
        if (actionable(list[i])) return i;
      }
      return from;
    };
    const onKey = (e: KeyboardEvent) => {
      const inSub = subOpen >= 0 && subActive >= 0;
      const handled = ['Escape', 'ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Enter', ' ', 'Tab'].includes(e.key);
      if (!handled) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { if (subOpen >= 0) { setSubOpen(-1); setSubActive(-1); } else close(); return; }
      if (e.key === 'Tab') { close(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        if (inSub) setSubActive(step(sub, subActive, dir));
        else { setActive(step(items, active < 0 && dir === 1 ? -1 : active, dir)); setSubOpen(-1); }
        return;
      }
      if (e.key === 'ArrowRight') {
        const it = items[active];
        if (!inSub && it && it !== 'sep' && it.submenu) { setSubOpen(active); setSubActive(step(it.submenu, -1, 1)); }
        return;
      }
      if (e.key === 'ArrowLeft') { if (subOpen >= 0) { setSubOpen(-1); setSubActive(-1); } return; }
      // Enter / Space
      if (inSub) pick(sub, subActive, false);
      else if (active >= 0) {
        const it = items[active];
        if (it !== 'sep' && it.submenu) { setSubOpen(active); setSubActive(step(it.submenu, -1, 1)); }
        else pick(items, active, true);
      }
    };
    const inside = (t: EventTarget | null) => !!t && (rootRef.current?.contains(t as Node) || subRef.current?.contains(t as Node));
    // The button that opened it is left to the click: closing on the press would let that same click open it again.
    const onTrigger = (t: EventTarget | null) => !!t && !!menu.trigger?.contains(t as Node);
    const onDown = (e: MouseEvent) => { if (!inside(e.target) && !onTrigger(e.target)) close(); };
    const onClick = (e: MouseEvent) => { if (onTrigger(e.target)) { e.preventDefault(); e.stopPropagation(); close(); } };
    // The user scrolling anywhere else closes it. A scroll nobody asked for (the chat following a reply as it streams)
    // closes it only when the box that scrolled holds what the menu was opened from, which has moved away under it.
    const onWheel = (e: Event) => { if (!inside(e.target)) close(); };
    const onScroll = (e: Event) => {
      if (inside(e.target)) return;
      const box = e.target instanceof Element ? e.target : null; // null: the page itself scrolled
      if (!box || !menu.anchor || box.contains(menu.anchor)) close();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('click', onClick, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('wheel', onWheel, true);
    window.addEventListener('touchmove', onWheel, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('touchmove', onWheel, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  });

  const hidden: React.CSSProperties = { visibility: 'hidden', left: 0, top: 0 };
  const rootStyle = { ...(pos ?? hidden), ...(menu.minWidth ? { minWidth: menu.minWidth } : {}) };
  return (
    <>
      <List items={items} active={subOpen >= 0 && subActive < 0 ? subOpen : active} subOpen={subOpen} listRef={rootRef} label="Actions" roomy={menu.roomy}
        style={rootStyle} projectPicker={menu.projectPicker}
        onHover={hoverRoot}
        onPick={(i) => pick(items, i, true)} />
      {subOpen >= 0 && (
        <List items={sub} active={subActive} subOpen={-1} listRef={subRef} label={(items[subOpen] as MenuAction).label}
          style={subPos ?? hidden} onHover={setSubActive} onPick={(i) => pick(sub, i, false)} onEnter={() => clearTimeout(switchTimer.current)} />
      )}
    </>
  );
}
