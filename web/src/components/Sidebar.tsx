import { useStore } from '../store.ts';

export default function Sidebar() {
  const { conversations, activeId, select, liveTurns, openPanel } = useStore();
  return (
    <aside className="w-64 border-r border-neutral-200 bg-white flex flex-col">
      <div className="px-4 py-3 font-semibold border-b border-neutral-200 flex items-center justify-between">
        <span>Agents</span>
        <button onClick={() => openPanel({ kind: 'new' })} className="text-sm font-normal text-blue-600 hover:underline">+ New agent</button>
      </div>
      <ul className="flex-1 overflow-y-auto">
        {conversations.map((c) => (
          <li key={c.id}>
            <button
              onClick={() => void select(c.id)}
              className={`w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-neutral-100 ${activeId === c.id ? 'bg-neutral-100' : ''}`}
            >
              <span className="text-2xl">{c.members[0]?.avatar ?? '💬'}</span>
              <span className="flex-1 truncate">{c.title}</span>
              {liveTurns[c.id] && <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />}
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
