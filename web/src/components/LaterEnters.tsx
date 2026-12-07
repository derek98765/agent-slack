import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { PresenceContext } from 'motion/react';

/** Put inside a page that an `<AnimatePresence initial={false}>` holds (the stage and Chat's main pane in App.tsx).
 *  `initial={false}` is meant to skip only what is there on the first render, but motion keeps that page's presence
 *  context at `initial: false` for the page's whole life, so nothing mounted inside it later would play its enter
 *  either: a conversation switched to, a new message, a new row in the activity panel. After the first render this
 *  hands everything below a context without it; what was already there stays as it was. */
export default function LaterEnters({ children }: { children: ReactNode }) {
  const context = useContext(PresenceContext);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const value = useMemo(() => (context && mounted && context.initial === false ? { ...context, initial: undefined } : context),
    [context, mounted]);
  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
}
