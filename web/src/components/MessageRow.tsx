import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { splitAttachments, type Agent } from 'shared';
import { formatTime, imagePaths, messageParts, splitRoutingLines, type GroupItem, type MessageGroup, type Part } from '../format.ts';
import { boldMentions } from '../mentions.ts';
import { useStore } from '../store.ts';
import { AgentAvatar, UserAvatar } from './Avatar.tsx';
import ToolCallGroup from './ToolCallRow.tsx';

/** Images an agent made or mentioned: a file that cannot be served (deleted, out of reach) simply does not show. */
function AgentImages({ paths, conversationId }: { paths: string[]; conversationId: string }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const shown = paths.filter((p) => !hidden.has(p));
  if (!shown.length) return null;
  return (
    <div className="msg-images">
      {shown.map((p) => {
        const src = `/api/local-image?conv=${encodeURIComponent(conversationId)}&path=${encodeURIComponent(p)}`;
        return <a key={p} href={src} target="_blank" rel="noreferrer" title={p}><img src={src} alt={p.split('/').pop()} onError={() => setHidden((h) => new Set(h).add(p))} /></a>;
      })}
    </div>
  );
}

/** A brief the app posted when a task card moved: its first line as a card, the rest (what the PM read) behind a toggle. */
function TaskBrief({ text, memberNames }: { text: string; memberNames: string[] }) {
  const [open, setOpen] = useState(false);
  const conv = useStore((s) => s.conversations.find((c) => c.id === s.activeId));
  const openTask = useStore((s) => s.openTask);
  const [first, ...rest] = text.split('\n');
  const m = /^Moved to ([^:]+): (.*)$/.exec(first);
  return (
    <div className="task-brief">
      <div className="flex items-center gap-2 flex-wrap text-[15px]">
        <span className="chip">{m ? `Moved to ${m[1]}` : 'Task'}</span>
        <span className="font-black min-w-0">{m ? m[2] : first}</span>
        {conv?.taskId && conv.workspaceId && <button className="task-link text-[14px]" onClick={() => void openTask(conv.taskId!, conv.workspaceId!)}>Open task</button>}
        {rest.join('').trim() && <button className="text-[13px] ml-auto hover:underline" style={{ color: 'var(--ink-muted)' }} onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide brief' : 'Show brief'}</button>}
      </div>
      {open && <div className="mt-2 text-[14px]"><Markdown text={rest.join('\n').trim()} memberNames={memberNames} /></div>}
    </div>
  );
}

/** An orchestrator's assignments, one compact chip per agent; any other lines as plain text. */
export function RoutingLines({ text, memberNames }: { text: string; memberNames: string[] }) {
  return (
    <div className="space-y-1">
      {splitRoutingLines(text, memberNames).map((l, i) =>
        'to' in l ? (
          <div key={i} className="route-chip"><span style={{ color: 'var(--ink-muted)' }}>→</span> <b>{l.to}</b>: {l.task}</div>
        ) : 'then' in l ? (
          <div key={i} className="text-[12px] uppercase tracking-wide pl-1" style={{ color: 'var(--ink-muted)' }}>then</div>
        ) : (
          <div key={i} className="text-[15px]">{l.text}</div>
        ),
      )}
    </div>
  );
}

function Markdown({ text, memberNames }: { text: string; memberNames: string[] }) {
  const me = useStore((s) => s.profile.displayName);
  return <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>{boldMentions(text, [...memberNames, me])}</ReactMarkdown>;
}

function PartView({ part, memberNames }: { part: Part; memberNames: string[] }) {
  if (part.kind === 'tools') return <ToolCallGroup calls={part.calls} />;
  return <Markdown text={part.text} memberNames={memberNames} />;
}

interface Props { group: MessageGroup; item: GroupItem; first: boolean; agent?: Agent; highlighted: boolean; memberNames?: string[] }

/** One message as rows: a reply is one row per paragraph (tool calls between them), plain text like Slack's; only the live
 *  thinking / typing indicator is a bubble. Name and time go on the first row of the group, the cost on the last row of the message. */
export default function MessageRow({ group, item, first, agent, highlighted, memberNames = [] }: Props) {
  const profile = useStore((s) => s.profile);
  const openAgent = useStore((s) => s.openAgent);
  const activeId = useStore((s) => s.activeId);
  const cwd = useStore((s) => (s.activeId ? s.targets[s.activeId]?.cwd ?? null : null));
  const mine = group.sender === 'user';
  const name = mine ? profile.displayName : agent?.name ?? 'Agent';
  const cost = item.costUsd != null ? <span className="msg-time">${item.costUsd.toFixed(3)}</span> : null;
  const attached = mine ? splitAttachments(item.text || item.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n\n')) : null;
  const parts: Part[] = attached
    ? [{ kind: 'text', key: 'all', text: attached.text }]
    : item.kind === 'routing'
      ? [{ kind: 'text', key: 'all', text: item.text || item.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n\n') }]
      : messageParts(item.blocks, item.liveText);
  if (!parts.length) return null;

  return (
    <div id={`msg-${item.id}`} className={highlighted ? 'highlight' : ''}>
      {parts.map((part, i) => {
        const head = first && i === 0;
        const last = i === parts.length - 1;
        return (
          <div key={part.key} className={`msg-row ${head ? '' : 'cont'}`}>
            {head
              ? (mine ? <UserAvatar profile={profile} /> : agent
                ? <button className="self-start" onClick={() => openAgent(agent.id)} title={`View ${agent.name}'s page`} aria-label={`View ${agent.name}'s page`}><AgentAvatar agent={agent} /></button>
                : <AgentAvatar agent={agent} />)
              : <div className="hover-time">{i === 0 ? formatTime(item.createdAt) : ''}</div>}
            <div className="msg-body">
              {head && (
                <div className="font-black leading-tight mb-0.5">
                  {!mine && agent ? <button className="agent-link font-black" onClick={() => openAgent(agent.id)}>{name}</button> : name}
                  <span className="msg-time">{formatTime(item.createdAt)}</span>
                  {last && cost}
                </div>
              )}
              {i === 0 && item.kind === 'ask' && <div><span className="ask-tag">Question for you</span></div>}
              {item.kind === 'routing'
                ? <RoutingLines text={item.text} memberNames={memberNames} />
                : item.kind === 'task'
                  ? <TaskBrief text={item.text} memberNames={memberNames} />
                  : <PartView part={part} memberNames={memberNames} />}
              {last && attached && attached.images.length > 0 && (
                <div className="msg-images">
                  {attached.images.map((p) => {
                    const src = `/api/uploads/${p.split('/').pop()}`;
                    return <a key={p} href={src} target="_blank" rel="noreferrer"><img src={src} alt="Attached image" /></a>;
                  })}
                </div>
              )}
              {last && !mine && activeId && item.liveText === undefined && (
                <AgentImages paths={imagePaths(item.blocks, cwd)} conversationId={activeId} />
              )}
              {!head && last && cost}
            </div>
          </div>
        );
      })}
    </div>
  );
}
