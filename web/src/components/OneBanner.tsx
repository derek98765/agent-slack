import { useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import Icon from './Icon.tsx';
import { IconButton } from './ui/Controls.tsx';

/** Shows one of its banners at a time, with a "1/3" pager beside it when there are more. Each child that renders
 *  an element is a banner; the others stay mounted, hidden, so their state is kept. */
export default function OneBanner({ className = '', children }: { className?: string; children: ReactNode }) {
  const items = useRef<HTMLDivElement>(null);
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const [index, setIndex] = useState(0);
  const count = items.current?.children.length ?? 0;
  const at = Math.min(index, Math.max(0, count - 1));

  // Banners come and go on their own (they return null), so the DOM is what says how many there are.
  useLayoutEffect(() => {
    changed();
    const observer = new MutationObserver(changed);
    observer.observe(items.current!, { childList: true });
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    Array.from(items.current!.children).forEach((el, i) => el.toggleAttribute('data-off', i !== at));
  });

  const step = (by: number) => setIndex((at + by + count) % count);
  return (
    <div className={`one-banner ${className}`} hidden={!count}>
      <div ref={items} className="one-banner-items">{children}</div>
      {count > 1 && (
        <div className="one-banner-pager" role="group" aria-label={`${count} notifications`}>
          <IconButton type="button" onClick={() => step(-1)} aria-label="Previous notification" data-tip="Previous"><Icon name="chevron-left" size={14} /></IconButton>
          <span className="num" aria-live="polite">{at + 1}/{count}</span>
          <IconButton type="button" onClick={() => step(1)} aria-label="Next notification" data-tip="Next"><Icon name="chevron-right" size={14} /></IconButton>
        </div>
      )}
    </div>
  );
}
