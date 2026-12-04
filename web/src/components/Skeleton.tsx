import { Card } from './ui/Controls.tsx';
import type { CSSProperties, ReactNode } from 'react';

// Loading placeholders (DESIGN.md, States → Loading): grey shimmer blocks the size of what will load, so nothing
// jumps when it arrives. Everything here is hidden from screen readers; `SkelBox` announces "Loading…" once.

type Size = number | string;
const px = (v: Size | undefined) => (typeof v === 'number' ? `${v}px` : v);

/** One shimmer block. `w` / `h` are its size (numbers are px); `shape` rounds it. */
export function Skeleton({ w = '100%', h = 14, shape, dark = false, className = '', style }: {
  w?: Size; h?: Size; shape?: 'round' | 'md' | 'lg'; dark?: boolean; className?: string; style?: CSSProperties;
}) {
  return <span aria-hidden className={`skel shrink-0${shape ? ` ${shape}` : ''}${dark ? ' on-dark' : ''} ${className}`}
    style={{ width: px(w), height: px(h), ...style }} />;
}

/** The loading region: one "Loading…" for screen readers around any skeletons. */
export function SkelBox({ label = 'Loading…', className = '', children }: { label?: string; className?: string; children: ReactNode }) {
  return <div role="status" aria-label={label} aria-busy="true" className={className}>{children}</div>;
}

// Widths that look like real text: never all the same, so a skeleton doesn't read as a table of bars.
const WIDTHS = ['92%', '78%', '64%', '86%', '52%', '70%', '95%', '58%'];
const width = (i: number) => WIDTHS[i % WIDTHS.length];

/** A few lines of text; the last one is shorter, like the end of a paragraph. */
export function SkelLines({ lines = 3, h = 12, gap = 8, seed = 0, dark = false }: { lines?: number; h?: number; gap?: number; seed?: number; dark?: boolean }) {
  return (
    <span aria-hidden className="flex flex-col min-w-0 flex-1" style={{ gap }}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} h={h} w={i === lines - 1 && lines > 1 ? '45%' : width(i + seed)} dark={dark} />
      ))}
    </span>
  );
}

/** A row: a square (or round) avatar, then a name bar and optional lines of text under it. */
export function SkelAvatarRow({ size = 36, lines = 1, seed = 0, round = false, dark = false, className = '' }: {
  size?: number; lines?: number; seed?: number; round?: boolean; dark?: boolean; className?: string;
}) {
  return (
    <div aria-hidden className={`skel-row ${className}`}>
      <Skeleton w={size} h={size} shape={round ? 'round' : 'md'} dark={dark} />
      <span className="skel-stack skel-avatar-stack">
        <Skeleton h={12} w={`${30 + ((seed * 17) % 25)}%`} dark={dark} />
        {lines > 0 && <SkelLines lines={lines} seed={seed} dark={dark} />}
      </span>
    </div>
  );
}

/** A chat message: avatar, name + time, then 1–3 lines. `seed` varies the shape so a column of them looks real. */
export function SkelMessage({ seed = 0 }: { seed?: number }) {
  const lines = 1 + (seed % 3);
  return (
    <div aria-hidden className="msg-row">
      <Skeleton w={44} h={44} shape="md" />
      <span className="skel-message-stack flex flex-col min-w-0">
        <span className="flex items-center gap-2"><Skeleton h={13} w={90 + ((seed * 37) % 60)} /><Skeleton h={10} w={48} /></span>
        <SkelLines lines={lines} seed={seed} />
      </span>
    </div>
  );
}

/** A column of chat messages, for a conversation that's still loading. */
export function SkelMessages({ count = 5 }: { count?: number }) {
  return (
    <SkelBox label="Loading messages…" className="flex flex-col min-h-0 pb-2">
      {Array.from({ length: count }, (_, i) => <SkelMessage key={i} seed={i} />)}
    </SkelBox>
  );
}

/** A card-shaped block with a face and text, for grids of cards (templates, agents). */
export function SkelCard({ className = '', face = 64, lines = 3, seed = 0, center = false }: { className?: string; face?: number; lines?: number; seed?: number; center?: boolean }) {
  return (
    <Card aria-hidden className={className}>
      {center ? (
        <span className="flex flex-col items-center gap-2 w-full">
          <Skeleton w={face} h={face} shape="md" />
          <Skeleton h={13} w="60%" />
          <Skeleton h={10} w="80%" />
        </span>
      ) : (
        <>
          <span className="flex items-center gap-3">
            <Skeleton w={face} h={face} shape="lg" />
            <span className="skel-stack"><Skeleton h={14} w="70%" /><Skeleton h={10} w="40%" /></span>
          </span>
          <span className="mt-3 flex"><SkelLines lines={lines} seed={seed} h={10} /></span>
        </>
      )}
    </Card>
  );
}

/** `n` copies of whatever `render(i)` draws. */
export function Repeat({ n, render }: { n: number; render: (i: number) => ReactNode }) {
  return <>{Array.from({ length: n }, (_, i) => <span key={i} className="skel-group">{render(i)}</span>)}</>;
}
