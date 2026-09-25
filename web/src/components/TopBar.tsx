import { useEffect, useRef } from 'react';
import { useStore } from '../store.ts';
import { formatTime } from '../format.ts';
import { useNav } from '../nav.ts';
import Icon from './Icon.tsx';

/** Bold the query inside a short snippet around its first occurrence. */
function Snippet({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return <>{text.slice(0, 120)}</>;
  const start = Math.max(0, i - 40);
  return (
    <>
      {start > 0 ? '…' : ''}{text.slice(start, i)}<b>{text.slice(i, i + q.length)}</b>{text.slice(i + q.length, i + q.length + 80)}
    </>
  );
}

export default function TopBar() {
  const { searchQuery, setSearchQuery, searchHits, jumpTo, profile } = useStore();
  const root = useRef<HTMLElement>(null);
  const { index, places, back, forward } = useNav();
  // Click anywhere outside the search area dismisses the results.
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setSearchQuery(''); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [setSearchQuery]);
  return (
    <header ref={root} className="relative flex items-center justify-center" style={{ gridColumn: '1 / -1', background: 'transparent' }}>
      <div className="top-nav">
        <button onClick={back} disabled={index <= 0} aria-label="Back" title="Back"><Icon name="arrow-left" size={18} /></button>
        <button onClick={forward} disabled={index >= places.length - 1} aria-label="Forward" title="Forward"><Icon name="arrow-right" size={18} /></button>
      </div>
      <div className="search-wrap">
      <Icon name="search" size={15} className="search-icon" />
      <input
        className="search-input"
        placeholder="Search Agent Chat"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') setSearchQuery(''); }}
        aria-label="Search"
      />
      </div>
      {searchQuery.trim() && (
        <div className="search-pop">
          {searchHits.length === 0 && <div className="px-4 py-3 text-[13px]" style={{ color: 'var(--ink-muted)' }}>No messages match “{searchQuery}”</div>}
          {searchHits.map((h) => (
            <button key={h.message.id} className="search-hit" onClick={() => void jumpTo(h)}>
              <div className="flex items-baseline gap-2 text-[13px]">
                <span className="font-black">{h.conversationTitle}</span>
                <span style={{ color: 'var(--ink-muted)' }}>{h.message.sender === 'user' ? profile.displayName : h.message.sender}</span>
                <span className="ml-auto" style={{ color: 'var(--ink-muted)' }}>{formatTime(h.message.createdAt)}</span>
              </div>
              <div className="text-[14px] truncate"><Snippet text={h.message.text} q={searchQuery.trim()} /></div>
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
