import { useEffect, useRef, useState } from 'react';
import type { ConversationMode } from 'shared';
import Icon from './Icon.tsx';

/** What each channel mode does, for titles and hints. */
export const MODE_HINTS: Record<ConversationMode, string> = {
  work: 'Work: agents do the task. The orchestrator (or, without one, the app) picks who; they work together or in steps, and an @mention in a reply brings in that agent.',
  discuss: 'Discuss: agents take turns on your message, one at a time, each reading what the others said, for a few rounds. The orchestrator sums up.',
};

/** The Work / Discuss toggle: in the channel header (small) and the new-channel form. */
export default function ModeSwitch({ value, onChange, small, disabled }: {
  value: ConversationMode; onChange: (mode: ConversationMode) => void; small?: boolean; disabled?: boolean;
}) {
  return (
    <div className={`seg${small ? ' small' : ''}`} role="group" aria-label="Channel mode">
      {(['work', 'discuss'] as const).map((m) => (
        <button key={m} type="button" aria-pressed={value === m} disabled={disabled} title={MODE_HINTS[m]}
          onClick={() => { if (value !== m) onChange(m); }}>
          {m === 'work' ? 'Work' : 'Discuss'}
        </button>
      ))}
    </div>
  );
}

/** One line per mode for the composer's mode menu. */
const MODE_LINES: Record<ConversationMode, { label: string; line: string; icon: 'task' | 'chat' }> = {
  work: { label: 'Work', line: 'Agents take on the task. The orchestrator, or the app, picks who.', icon: 'task' },
  discuss: { label: 'Discuss', line: 'Agents take turns and reply to each other, for a few rounds.', icon: 'chat' },
};

/** The channel's mode as a menu at the top right of the composer, like a mode picker: the button shows the current
 *  mode, the menu opens above it with a line on each. Esc or a click outside closes it. */
export function ModeMenu({ value, onChange }: { value: ConversationMode; onChange: (mode: ConversationMode) => void }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    // Capture, and mark it handled, so a modal around the switch stays open.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    box.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true); };
  }, [open]);
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(box.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  };
  const current = MODE_LINES[value];
  return (
    <span className="mode-menu">
      <button ref={btn} type="button" className="mode-btn" aria-haspopup="menu" aria-expanded={open}
        aria-label={`Channel mode: ${current.label}`} title={MODE_HINTS[value]} onClick={() => setOpen((o) => !o)}>
        <Icon name={current.icon} size={14} />{current.label}<Icon name="chevron-down" size={12} />
      </button>
      {open && (
        <div ref={box} role="menu" aria-label="Channel mode" className="mode-pop" onKeyDown={move}>
          {(['work', 'discuss'] as const).map((m) => (
            <button key={m} type="button" role="menuitemradio" aria-checked={value === m} title={MODE_HINTS[m]}
              onClick={() => { setOpen(false); if (value !== m) onChange(m); }}>
              <Icon name={MODE_LINES[m].icon} size={16} />
              <span className="mode-text"><b>{MODE_LINES[m].label}</b><span>{MODE_LINES[m].line}</span></span>
              <span className="mode-check">{value === m && <Icon name="check" size={14} />}</span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
