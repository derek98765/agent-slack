import { useStore } from '../store.ts';

export default function TopBar() {
  const { searchQuery, setSearchQuery } = useStore();
  return (
    <header className="relative flex items-center justify-center" style={{ gridColumn: '1 / -1', background: 'var(--top-bg)' }}>
      <input
        className="search-input"
        placeholder="Search Agent Chat"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        aria-label="Search"
      />
      <span className="absolute right-4 text-white/80 text-sm select-none" title="Agent Chat">?</span>
    </header>
  );
}
