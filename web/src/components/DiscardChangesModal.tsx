import { Button } from './ui/Controls.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, useIsPresent } from 'motion/react';
import { useStore } from '../store.ts';
import Modal, { ModalHead } from './Modal.tsx';

/** Asked before leaving the create or edit agent page with unsaved edits. Esc, × and the backdrop keep editing. */
export default function DiscardChangesModal({ onCancel, onDiscard }: { onCancel: () => void; onDiscard: () => void }) {
  return (
    <Modal label="Discard your unsaved changes?" onClose={onCancel} top className="w-[468px]">
      <ModalHead title="Discard your unsaved changes?" onClose={onCancel} className="px-7 pt-7 pb-2" />
      <p className="px-7 text-sm text-ink-muted">Your edits haven't been saved. If you leave now, they'll be lost.</p>
      <div className="flex gap-3 justify-end px-7 pt-8 pb-7">
        <Button onClick={onCancel} autoFocus>Continue Editing</Button>
        <Button appearance="danger" onClick={onDiscard}>Discard Changes</Button>
      </div>
    </Modal>
  );
}

/** For a create or edit agent page: `leave(action)` closes the page and runs `action`, asking first when `isDirty()`.
 *  It's also registered as the store's `editorGuard`, so the rail, top bar and workspace menu ask the same way.
 *  Render `discard` somewhere in the page. */
export function useLeaveGuard(isDirty: () => boolean, close: () => void) {
  const [pending, setPending] = useState<(() => void) | null>(null);
  const latest = useRef({ isDirty, close });
  latest.current = { isDirty, close };
  const leave = useCallback((action: () => void = () => {}) => {
    const go = () => { latest.current.close(); action(); };
    if (latest.current.isDirty()) setPending(() => go); else go();
  }, []);
  // A page swiping out (App.tsx) is already left: it stops guarding at once, not when the swipe ends.
  const present = useIsPresent();
  useEffect(() => {
    if (!present) return;
    useStore.setState({ editorGuard: leave });
    return () => { if (useStore.getState().editorGuard === leave) useStore.setState({ editorGuard: null }); };
  }, [leave, present]);
  const discard = (
    <AnimatePresence>
      {pending && <DiscardChangesModal key="discard" onCancel={() => setPending(null)} onDiscard={() => { setPending(null); pending(); }} />}
    </AnimatePresence>
  );
  return { leave, discard };
}
