import { Button, TextField } from './ui/Controls.tsx';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.ts';
import { formatTime } from '../format.ts';
import { useNav } from '../nav.ts';
import headquartrLogo from '../images/logo/headquartr-logo.png';
import Icon from './Icon.tsx';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import { useStatusPanel } from '../statusPanel.ts';

/** Bold the query (or, for several words, the first one found) inside a short snippet around it. */
function Snippet({ text, q: query }: { text: string; q: string }) {
  const lower = text.toLowerCase();
  const q = [query, ...query.split(/\s+/)].find((w) => w && lower.includes(w.toLowerCase())) ?? query;
  const i = lower.indexOf(q.toLowerCase());
  if (i < 0) return <>{text.slice(0, 120)}</>;
  const start = Math.max(0, i - 40);
  return (
    <>
      {start > 0 ? '…' : ''}{text.slice(start, i)}<b>{text.slice(i, i + q.length)}</b>{text.slice(i + q.length, i + q.length + 80)}
    </>
  );
}

export default function TopBar() {
  const { searchQuery, setSearchQuery, searchHits, searching, jumpTo, profile, conversations } = useStore();
  const root = useRef<HTMLElement>(null);
  // The highlighted hit for arrow keys; -1 = none. New results start from the top again.
  const [active, setActive] = useState(-1);
  useEffect(() => setActive(-1), [searchHits]);
  const senderName = (m: (typeof searchHits)[number]['message']) =>
    m.sender === 'user' ? profile.displayName : m.sender === 'agent'
      ? conversations.flatMap((c) => c.members).find((a) => a.id === m.agentId)?.name ?? 'agent' : 'system';
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') setSearchQuery('');
    else if (e.key === 'ArrowDown' && searchHits.length) { e.preventDefault(); setActive((i) => (i + 1) % searchHits.length); }
    else if (e.key === 'ArrowUp' && searchHits.length) { e.preventDefault(); setActive((i) => (i <= 0 ? searchHits.length - 1 : i - 1)); }
    else if (e.key === 'Enter' && searchHits[active]) { e.preventDefault(); leaveEditor(() => void jumpTo(searchHits[active])); }
  };
  const { index, places, back, forward } = useNav();
  const leaveEditor = useStore((s) => s.leaveEditor);
  const status = useStatusPanel();
  // Click anywhere outside the search area dismisses the results.
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setSearchQuery(''); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [setSearchQuery]);
  return (
    <header ref={root} className="on-frame relative flex items-center justify-center col-span-full">
      <div className="top-nav">
        <img src={headquartrLogo} alt="Headquartr" className="top-nav-logo" />
        <Button appearance="plain" onClick={() => leaveEditor(back)} disabled={index <= 0} aria-label="Back" data-tip="Back"><Icon name="arrow-left" size={16} /></Button>
        <Button appearance="plain" onClick={() => leaveEditor(forward)} disabled={index >= places.length - 1} aria-label="Forward" data-tip="Forward"><Icon name="arrow-right" size={16} /></Button>
      </div>
      <div className="search-wrap">
      <Icon name="search" size={14} className="search-icon" />
      <TextField appearance="inline"
        className="search-input"
        placeholder="Search Headquartr"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        onKeyDown={onKey}
        aria-label="Search"
        role="combobox"
        aria-expanded={!!searchQuery.trim()}
        aria-controls="search-results"
        aria-activedescendant={active >= 0 && searchHits[active] ? `hit-${searchHits[active].message.id}` : undefined}
      />
      </div>
      {status.toggle && <Button appearance="plain" className="top-status" aria-label="Status" data-tip={status.open ? 'Close status' : 'Status'}
        aria-pressed={status.open} onClick={(e) => status.toggle?.(e.currentTarget)}><Icon name="panel-right" size={18} filled={status.open} /></Button>}
      {searchQuery.trim() && (
        <div className="search-pop" id="search-results" role="listbox" aria-label="Search results">
          {searching && searchHits.length === 0 && (
            <SkelBox label="Searching…">
              {[0, 1, 2].map((i) => (
                <div key={i} className="search-hit" aria-hidden>
                  <span className="flex items-center gap-2"><Skeleton h={11} w={81 + i * 14} /><Skeleton h={10} w={54} /><Skeleton h={9} w={43} className="ml-auto" /></span>
                  <Skeleton h={11} w={`${60 + i * 12}%`} className="mt-2" />
                </div>
              ))}
            </SkelBox>
          )}
          {!searching && searchHits.length === 0 && <div className="px-4 py-3 text-ui text-ink-muted">No messages match “{searchQuery}”</div>}
          {searchHits.map((h, i) => (
            <Button appearance="plain" key={h.message.id} id={`hit-${h.message.id}`} role="option" aria-selected={i === active}
              className={`search-hit ${i === active ? 'active' : ''}`} onClick={() => leaveEditor(() => void jumpTo(h))} onMouseEnter={() => setActive(i)}
              ref={i === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}>
              <div className="flex items-baseline gap-2 text-ui">
                <span className="font-black">{h.conversationTitle}</span>
                <span className="text-ink-muted">{senderName(h.message)}</span>
                <span className="ml-auto text-ink-muted">{formatTime(h.message.createdAt)}</span>
              </div>
              <div className="text-sm truncate"><Snippet text={h.message.text} q={searchQuery.trim()} /></div>
            </Button>
          ))}
        </div>
      )}
    </header>
  );
}
