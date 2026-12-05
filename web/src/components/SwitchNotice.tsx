import { Button } from './ui/Controls.tsx';
import { useLayoutEffect, useRef, useState } from 'react';
import type { Agent, EngineSwitch } from 'shared';
import { api } from '../api.ts';
import { errText, tell } from '../dialog.tsx';
import { switchStatus } from '../engineSwitch.ts';
import { useStore, workingAgentIds } from '../store.ts';

/** An agent's switch to another engine that hasn't happened yet: what it waits for, and Cancel. Above the message box of
 *  its chats (`here`), and under "Runs on" in its settings. Nothing when no switch waits. `focusNext` puts the keyboard
 *  focus somewhere sensible when the notice goes away with the focus on its button. */
export default function SwitchNotice({ agent, here, focusNext }: { agent: Agent; here?: string; focusNext: () => void }) {
  return agent.switching ? <Notice agent={agent} switching={agent.switching} here={here} focusNext={focusNext} /> : null;
}

function Notice({ agent, switching, here, focusNext }: { agent: Agent; switching: EngineSwitch; here?: string; focusNext: () => void }) {
  const conversations = useStore((s) => s.conversations);
  const liveTurns = useStore((s) => s.liveTurns);
  const [cancelling, setCancelling] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const next = useRef(focusNext); next.current = focusNext;
  useLayoutEffect(() => {
    const el = button.current;
    // Runs before the button leaves the page, so it still has the focus it would take with it.
    return () => { if (el && document.activeElement === el) setTimeout(() => { if (!el.isConnected) next.current(); }); };
  }, []);
  const chats = conversations.filter((c) => switching.conversationIds.includes(c.id));
  // Of several replies, the ones still running. After a reload the app doesn't know of any until something arrives.
  const live = chats.filter((c) => workingAgentIds(liveTurns, c.id).includes(agent.id));
  const cancel = async () => {
    if (cancelling) return;
    const el = button.current;
    setCancelling(true);
    const refresh = () => useStore.getState().refresh().catch(() => { /* the agents.changed event does it too */ });
    try { await api.cancelSwitch(agent.id); await refresh(); }
    catch (e) {
      await Promise.all([tell(errText(e), `Couldn't cancel the switch`), refresh()]);
      if (!el?.isConnected) next.current(); // it went away behind the dialog
    }
    setCancelling(false);
  };
  return (
    <div className={here ? 'queue-strip switch-notice' : 'hint-box switch-notice mt-2'} role="status">
      <span className="min-w-0">{switchStatus({ ...agent, switching }, live.length ? live : chats, here)}</span>
      <Button compact ref={button} type="button" aria-disabled={cancelling} onClick={() => void cancel()}>Cancel switch</Button>
    </div>
  );
}
