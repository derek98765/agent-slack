import { useEffect, useRef } from 'react';
import { useStore } from '../store.ts';
import Composer from './Composer.tsx';
import MessageBubble from './MessageBubble.tsx';

export default function Thread() {
  const { activeId, conversations, messages, liveTurns, openPanel } = useStore();
  const conv = conversations.find((c) => c.id === activeId);
  const list = activeId ? messages[activeId] ?? [] : [];
  const live = activeId ? liveTurns[activeId] : undefined;
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [list.length, live?.liveText, live?.blocks.length]);

  if (!conv) return <main className="flex-1 grid place-items-center text-neutral-400">Pick a conversation</main>;
  const agentById = new Map(conv.members.map((a) => [a.id, a]));
  return (
    <main className="flex-1 flex flex-col min-w-0">
      <header className="px-4 py-3 border-b border-neutral-200 bg-white font-semibold flex items-center justify-between">
        <span>{conv.title}</span>
        {conv.members.length === 1 && (
          <button onClick={() => openPanel({ kind: 'edit', agentId: conv.members[0].id })} className="text-sm font-normal text-neutral-500 hover:text-neutral-900">Settings</button>
        )}
      </header>
      <div className="flex-1 overflow-y-auto px-4 py-2">
        {list.map((m) => (
          <MessageBubble key={m.id} sender={m.sender} agent={m.agentId ? agentById.get(m.agentId) : undefined} blocks={m.blocks} costUsd={m.costUsd} />
        ))}
        {live && <MessageBubble sender="agent" agent={agentById.get(live.agentId)} blocks={live.blocks} liveText={live.liveText || '…'} />}
        <div ref={bottom} />
      </div>
      <Composer />
    </main>
  );
}
