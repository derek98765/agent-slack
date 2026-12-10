import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** The place beside the app's rounded stage where a chat's side panel (Status, an agent's Activity) shows as its own card.
 *  App.tsx provides it; with none (a test, the first render) the panel stays where it is rendered. */
export const SidePaneSlot = createContext<HTMLElement | null>(null);

export function SidePane({ children }: { children: ReactNode }) {
  const slot = useContext(SidePaneSlot);
  return slot ? createPortal(children, slot) : children;
}
