import { useState } from 'react';
import type { Agent } from 'shared';
import { api } from '../api.ts';
import { errText, tell } from '../dialog.tsx';
import { switchStatus } from '../engineSwitch.ts';
import { useStore, workingAgentIds } from '../store.ts';

/** An agent's switch to another engine that hasn't happened yet: what it waits for, and Cancel. Above the message box of
 *  its chats (`here`), and under "Runs on" in its settings. Nothing when no switch waits. */
export default function SwitchNotice({ agent, here }: { agent: Agent; here?: string }) {
  const conversations = useStore((s) => s.conversations);
  const liveTurns = useStore((s) => s.liveTurns);
  const [cancelling, setCancelling] = useState(false);
  const { switching } = agent;
  if (!switching) return null;
  const chats = conversations.filter((c) => switching.conversationIds.includes(c.id));
  // Of several replies, the ones still running. After a reload the app doesn't know of any until something arrives.
  const live = chats.filter((c) => workingAgentIds(liveTurns, c.id).includes(agent.id));
  const cancel = async () => {
    setCancelling(true);
    try { await api.cancelSwitch(agent.id); } catch (e) { void tell(errText(e), `Couldn't cancel the switch`); }
    await useStore.getState().refresh().catch(() => { /* the agents.changed event does it too */ });
    setCancelling(false);
  };
  return (
    <div className={here ? 'queue-strip switch-notice' : 'hint-box switch-notice mt-2'} role="status">
      <span className="min-w-0">{switchStatus({ ...agent, switching }, live.length ? live : chats, here)}</span>
      <button type="button" className="btn small" disabled={cancelling} onClick={() => void cancel()}>Cancel switch</button>
    </div>
  );
}
