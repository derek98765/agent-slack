import { Button } from './ui/Controls.tsx';
import type { Agent } from 'shared';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';

export default function MentionPopover({ candidates, selected, onPick }: { candidates: Agent[]; selected: number; onPick: (a: Agent) => void }) {
  if (!candidates.length) return null;
  return (
    <div className="mention-pop absolute left-5 right-5 bottom-full mb-1 bg-(--surface-raised) rounded-md overflow-hidden z-20 border border-line shadow-(--shadow-pop)">
      <div className="px-3 py-1 text-2xs font-black uppercase text-ink-muted border-b border-line">Mention an agent</div>
      {candidates.map((a, i) => (
        <Button appearance="plain"
          key={a.id}
          onMouseDown={(e) => { e.preventDefault(); onPick(a); }}
          className={`w-full text-left px-3 py-1.5 flex items-center gap-2 text-sm${i === selected ? ' bg-accent text-surface' : ''}`}
        >
          {a.id === 'channel'
            ? <><span className="grid size-5 place-items-center shrink-0"><Icon name="at" size={16} /></span><span className="font-bold">@channel</span></>
            : <><AgentAvatar agent={a} size={20} /><span className="font-bold">{a.name}</span></>}
          <span className={`truncate text-xs ${i === selected ? 'quiet' : 'text-ink-muted'}`}>{a.persona.split('\n')[0]}</span>
        </Button>
      ))}
    </div>
  );
}
