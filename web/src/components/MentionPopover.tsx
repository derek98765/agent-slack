import { Button } from './ui/Controls.tsx';
import type { Agent, WorkspaceInfo } from 'shared';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import { shortenPath } from '../format.ts';

/** The list over the message box while a mention is typed. `title` heads it; each row is a button picked on mouse down,
 *  so the message box keeps the focus. */
function MentionList<T>({ title, candidates, selected, onPick, row }: {
  title: string; candidates: T[]; selected: number; onPick: (item: T) => void; row: (item: T, picked: boolean) => React.ReactNode;
}) {
  if (!candidates.length) return null;
  return (
    <div className="mention-pop absolute left-5 right-5 bottom-full mb-1 bg-(--surface-raised) rounded-md overflow-hidden z-20 border border-line shadow-(--shadow-pop)">
      <div className="px-3 py-1 text-2xs font-black uppercase text-ink-muted border-b border-line">{title}</div>
      {candidates.map((item, i) => (
        <Button appearance="plain"
          key={i}
          onMouseDown={(e) => { e.preventDefault(); onPick(item); }}
          className={`w-full text-left px-3 py-1.5 flex items-center gap-2 text-sm${i === selected ? ' bg-accent text-surface' : ''}`}
        >
          {row(item, i === selected)}
        </Button>
      ))}
    </div>
  );
}

export default function MentionPopover({ candidates, selected, onPick }: { candidates: Agent[]; selected: number; onPick: (a: Agent) => void }) {
  return (
    <MentionList title="Mention an agent" candidates={candidates} selected={selected} onPick={onPick} row={(a, picked) => <>
      {a.id === 'channel'
        ? <><span className="grid size-5 place-items-center shrink-0"><Icon name="at" size={14} /></span><span className="font-bold">@channel</span></>
        : <><AgentAvatar agent={a} size={18} /><span className="font-bold">{a.name}</span></>}
      <span className={`truncate text-xs ${picked ? 'quiet' : 'text-ink-muted'}`}>{a.persona.split('\n')[0]}</span>
    </>} />
  );
}

/** A DM's `#project` list (stage 47): picking one moves the chat there when the message is sent. */
export function ProjectMentionPopover({ candidates, selected, onPick }: { candidates: WorkspaceInfo[]; selected: number; onPick: (w: WorkspaceInfo) => void }) {
  return (
    <MentionList title="Move this chat to a project" candidates={candidates} selected={selected} onPick={onPick} row={(w, picked) => <>
      <WorkspaceAvatar ws={w} size={18} />
      <span className="font-bold shrink-0">{w.name}</span>
      <span className={`truncate text-xs ${picked ? 'quiet' : 'text-ink-muted'}`}>
        {w.missing ? 'Folder missing on this laptop' : w.path ? shortenPath(w.path) : 'No folder on this laptop yet'}
      </span>
    </>} />
  );
}
