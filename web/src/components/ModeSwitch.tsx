import { Button, Tabs } from './ui/Controls.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ConversationMode } from 'shared';
import Icon from './Icon.tsx';

/** What each channel mode does, for titles and hints. The mode with the id 'work' is called Build (stage 56). */
export const MODE_HINTS: Record<ConversationMode, string> = {
  work: 'Build: agents do the task. The Manager, as orchestrator, picks who; they work together or in steps, and an @mention in a reply brings in that agent.',
  discuss: 'Discuss: agents take turns on your message, one at a time, each reading what the others said, for a few rounds. The orchestrator sums up.',
  plan: 'Plan: nothing changes yet. The agent (in a channel, the Manager) reads, asks you what is unclear and shows a plan. Approving it switches to Build.',
};

/** The Build / Discuss toggle: in the channel header (small) and the new-channel form. */
export default function ModeSwitch({ value, onChange, small, disabled }: {
  value: ConversationMode; onChange: (mode: ConversationMode) => void; small?: boolean; disabled?: boolean;
}) {
  return (
    <Tabs appearance="segmented" className={`${small ? ' small' : ''}`} role="group" aria-label="Channel mode">
      {(['work', 'discuss'] as const).map((m) => (
        <Button appearance="plain" key={m} type="button" aria-pressed={value === m} disabled={disabled} data-tip={MODE_HINTS[m]}
          onClick={() => { if (value !== m) onChange(m); }}>
          {MODE_LINES[m].label}
        </Button>
      ))}
    </Tabs>
  );
}

/** One line per mode for the composer's mode menu: a channel's, and a DM's (Build and Plan only). */
const MODE_LINES: Record<ConversationMode, { label: string; line: string; dm?: string; icon: 'briefcase' | 'chat' | 'clipboard' }> = {
  work: { label: 'Build', line: 'Agents take on the task. The orchestrator picks who.', dm: 'The agent does the work, asking only as its settings say.', icon: 'briefcase' },
  discuss: { label: 'Discuss', line: 'Agents take turns and reply to each other, for a few rounds.', icon: 'chat' },
  plan: { label: 'Plan', line: 'The Manager asks what’s unclear and writes a plan for you to approve. Then the team does it.', dm: 'The agent asks what’s unclear and shows a plan. Nothing changes until you approve it.', icon: 'clipboard' },
};

/** The same, in a planning channel (read-only): the Manager leads, and an approved plan ends with a work channel. */
const PLANNING_HINTS: Partial<Record<ConversationMode, string>> = {
  discuss: 'Discuss: the Manager talks the idea through with you, asks what is unclear and suggests a team. Mention an agent with @ to hear from just them.',
  plan: 'Plan: nothing changes yet. The Manager asks what is unclear and shows a plan. Approving it returns to Discuss and the Manager opens a work channel to build it.',
};
const PLANNING_LINES: Partial<Record<ConversationMode, string>> = {
  discuss: 'The Manager talks it through, asks what’s unclear and suggests a team.',
  plan: 'The Manager writes a plan for you to approve. Then it opens a work channel to build it.',
};

/** The modes a conversation can pick from: a DM has no Discuss. */
export const modesFor = (kind: 'direct' | 'group'): ConversationMode[] => (kind === 'direct' ? ['work', 'plan'] : ['work', 'discuss', 'plan']);

/** Modes a conversation shows but can't pick, each with the tip saying why. A planning channel is read-only, so Build is greyed. */
export const lockedModesFor = (planning: boolean): Partial<Record<ConversationMode, string>> => (planning ? { work: 'Agents build in a work channel.' } : {});

/** The channel's mode as a menu in the composer's bottom bar, just left of Send, like a mode picker: the button shows the current
 *  mode, the menu opens above it with a line on each. Esc or a click outside closes it. */
export function ModeMenu({ value, onChange, modes = ['work', 'discuss', 'plan'], dm = false, locked = {}, planning = false }: {
  value: ConversationMode; onChange: (mode: ConversationMode) => void; modes?: ConversationMode[]; dm?: boolean;
  locked?: Partial<Record<ConversationMode, string>>; planning?: boolean;
}) {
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
      <Button appearance="plain" ref={btn} type="button" className={`mode-btn${value === 'plan' ? ' plan' : ''}`} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Mode: ${current.label}`} data-tip={(planning && PLANNING_HINTS[value]) || MODE_HINTS[value]} onClick={() => setOpen((o) => !o)}>
        <Icon name={current.icon} size={13} />{current.label}<Icon name="chevron-down" size={11} />
      </Button>
      {open && (
        <div ref={box} role="menu" aria-label="Mode" className="mode-pop" onKeyDown={move}>
          {modes.map((m) => (
            <Button appearance="plain" key={m} type="button" role="menuitemradio" aria-checked={value === m} data-tip={locked[m] ?? ((planning && PLANNING_HINTS[m]) || MODE_HINTS[m])} data-tip-side="left"
              aria-disabled={locked[m] ? true : undefined} aria-description={locked[m]}
              onClick={() => { if (locked[m]) return; setOpen(false); if (value !== m) onChange(m); }}>
              <Icon name={MODE_LINES[m].icon} size={14} />
              <span className="mode-text"><b>{MODE_LINES[m].label}</b><span>{(planning && PLANNING_LINES[m]) || (dm && MODE_LINES[m].dm) || MODE_LINES[m].line}</span></span>
              <span className="mode-check">{value === m && <Icon name="check" size={13} />}</span>
            </Button>
          ))}
        </div>
      )}
    </span>
  );
}
