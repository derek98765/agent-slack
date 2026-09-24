import { useStore, type View } from '../store.ts';

const ITEMS: { view: View; icon: string; label: string }[] = [
  { view: 'chat', icon: '💬', label: 'Chat' },
  { view: 'task', icon: '☑', label: 'Task' },
  { view: 'activity', icon: '🔔', label: 'Activity' },
];

/** The far-left rail, like Slack's: Chat is the messaging UI; Task and Activity get their pages in later stages. */
export default function Rail() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  return (
    <nav className="flex flex-col items-center gap-1 pt-3" style={{ background: 'var(--rail-bg)' }} aria-label="Sections">
      {ITEMS.map((it) => (
        <button key={it.view} className={`rail-item ${view === it.view ? 'active' : ''}`} onClick={() => setView(it.view)} aria-label={it.label} aria-current={view === it.view ? 'page' : undefined}>
          <span className="rail-icon">{it.icon}</span>
          <span className="text-[10px] font-bold">{it.label}</span>
        </button>
      ))}
    </nav>
  );
}
