import type { Agent } from 'shared';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';

export default function MentionPopover({ candidates, selected, onPick }: { candidates: Agent[]; selected: number; onPick: (a: Agent) => void }) {
  if (!candidates.length) return null;
  return (
    <div className="absolute left-5 right-5 bottom-full mb-1 bg-white rounded-lg overflow-hidden z-20" style={{ border: '1px solid var(--line)', boxShadow: '0 8px 24px rgba(0,0,0,.18)' }}>
      <div className="px-3 py-1 text-[12px] font-black uppercase" style={{ color: 'var(--ink-muted)', borderBottom: '1px solid var(--line)' }}>Mention an agent</div>
      {candidates.map((a, i) => (
        <button
          key={a.id}
          onMouseDown={(e) => { e.preventDefault(); onPick(a); }}
          className="w-full text-left px-3 py-1.5 flex items-center gap-2 text-[15px]"
          style={i === selected ? { background: 'var(--sb-active)', color: '#fff' } : undefined}
        >
          {a.id === 'channel'
            ? <><span className="grid place-items-center shrink-0" style={{ width: 20, height: 20 }}><Icon name="at" size={16} /></span><span className="font-bold">@channel</span></>
            : <><AgentAvatar agent={a} size={20} /><span className="font-bold">{a.name}</span></>}
          <span className="truncate text-[13px]" style={{ color: i === selected ? 'rgba(255,255,255,.8)' : 'var(--ink-muted)' }}>{a.persona.split('\n')[0]}</span>
        </button>
      ))}
    </div>
  );
}
