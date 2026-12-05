import { IconButton } from './ui/Controls.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useIsPresent } from 'motion/react';
import Icon from './Icon.tsx';
import { fade, modal, variants } from '../motion.ts';

// Open modals, newest last: only the top one answers Esc and keeps focus.
const stack: object[] = [];

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** The one modal: a backdrop, a box, Esc and a click on the backdrop to close, and focus kept inside. `busy` blocks
 *  closing (a save in flight). Put a `<ModalHead>` first for the usual title row, or build your own.
 *  It fades and scales in; render it inside an `<AnimatePresence>` (with a `key`) and it animates out too. */
export default function Modal({ label, labelledBy, onClose, busy = false, className = '', top = false, children }: {
  label?: string; labelledBy?: string; onClose: () => void; busy?: boolean; className?: string; top?: boolean; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Read while rendering: by the time effects run, a field's autoFocus has already taken the focus.
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  const close = useRef(onClose); close.current = onClose;
  const blocked = useRef(busy); blocked.current = busy;
  const downOnBackdrop = useRef(false);
  // While it animates out it's already closed: no keys, no clicks.
  const present = useIsPresent();
  const live = useRef(present); live.current = present;

  useEffect(() => {
    const me = {}; stack.push(me);
    const el = box.current!;
    // Keep a field's autoFocus (it runs before this); otherwise focus the box, so Tab starts at the first control.
    if (!el.contains(document.activeElement)) el.focus();
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me || !live.current) return;
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return; // a menu or popover inside handled it
        e.stopPropagation();
        if (!blocked.current) close.current();
      } else if (e.key === 'Tab') {
        const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => (x.offsetParent !== null || x === document.activeElement)
          && !(x instanceof HTMLInputElement && x.type === 'radio' && !x.checked)); // Tab stops only on a group's picked radio
        if (!items.length) { e.preventDefault(); return; }
        const first = items[0], last = items[items.length - 1];
        const inside = el.contains(document.activeElement);
        if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(me), 1);
      if (!el.isConnected && before?.isConnected) before.focus(); // not on StrictMode's trial unmount
    };
  }, []);

  return (
    <motion.div className={`modal-backdrop${top ? ' top' : ''}`} {...variants(fade)} style={present ? undefined : { pointerEvents: 'none' }}
      onMouseDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget; }}
      onMouseUp={(e) => { if (downOnBackdrop.current && e.target === e.currentTarget && !blocked.current && live.current) close.current(); downOnBackdrop.current = false; }}>
      <motion.div ref={box} className={`modal-box ${className}`} role="dialog" aria-modal="true" aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy} tabIndex={-1} variants={modal}>
        {children}
      </motion.div>
    </motion.div>
  );
}

/** The title row: an optional avatar (`lead`), a title and description, extra controls, and the corner close button.
 *  `className` sets the padding (default `px-5 pt-5 pb-3`) and anything else around it. */
export function ModalHead({ title, id, onClose, small = false, lead, description, className = 'px-5 pt-5 pb-3', children }: {
  title: ReactNode; id?: string; onClose: () => void; small?: boolean; lead?: ReactNode; description?: ReactNode; className?: string; children?: ReactNode;
}) {
  return (
    <div className={`modal-head corner-close-head ${className}`}>
      {lead}
      <div className="modal-head-copy">
        <h2 id={id} className={`modal-title ${small ? 'text-heading' : 'text-title'}`}>{title}</h2>
        {description && <p className="modal-description text-ui text-ink-muted">{description}</p>}
      </div>
      {children}
      <CornerClose onClose={onClose} />
    </div>
  );
}

export function CornerClose({ onClose, autoFocus, lightbox = false }: {
  onClose: () => void; autoFocus?: boolean; lightbox?: boolean;
}) {
  return (
    <IconButton type="button" appearance={lightbox ? 'plain' : 'standard'} className={lightbox ? 'corner-close lightbox-btn' : 'corner-close'} onClick={onClose}
      aria-label="Close" data-tip="Close" autoFocus={autoFocus}><Icon name="x" size={lightbox ? 20 : 16} /></IconButton>
  );
}
