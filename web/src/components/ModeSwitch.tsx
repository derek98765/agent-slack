import type { ConversationMode } from 'shared';

/** What each channel mode does, for titles and hints. */
export const MODE_HINTS: Record<ConversationMode, string> = {
  work: 'Work: the orchestrator assigns tasks, agents work together or in steps, and an @mention in a reply brings in that agent.',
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
