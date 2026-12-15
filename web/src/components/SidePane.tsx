import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { DUR, EASE_IN, EASE_OUT } from '../motion.ts';

/** The place beside the app's rounded stage where a chat's side panel (Status, an agent's Activity) shows as its own card.
 *  App.tsx provides it; with none (a test, the first render) the panel stays where it is rendered. */
export const SidePaneSlot = createContext<HTMLElement | null>(null);

const ease = (curve: readonly number[]) => curve as unknown as [number, number, number, number];

/** A drawer: it opens by growing from the right edge, the card sliding in as the chat makes room, and closes the same
 *  way back. Swapping what is in it (Status, an agent's Activity) doesn't move it. */
export function SidePane({ children }: { children: ReactNode }) {
  const slot = useContext(SidePaneSlot);
  const reduced = useReducedMotion();
  const pane = (
    <AnimatePresence initial={false}>
      {children ? (
        <motion.div key="pane" className="side-pane" initial={{ width: 0 }}
          animate={{ width: 'auto', transition: reduced ? { duration: 0 } : { duration: DUR.slow, ease: ease(EASE_OUT) } }}
          exit={{ width: 0, transition: reduced ? { duration: 0 } : { duration: DUR.base, ease: ease(EASE_IN) } }}>
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
  return slot ? createPortal(pane, slot) : pane;
}
