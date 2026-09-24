import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import type { Agent, MessageBlock } from 'shared';
import { formatTime, type GroupItem, type MessageGroup } from '../format.ts';
import { boldMentions } from '../mentions.ts';
import ToolCallRow from './ToolCallRow.tsx';

export function Blocks({ blocks, liveText, memberNames = [] }: { blocks: MessageBlock[]; liveText?: string; memberNames?: string[] }) {
  const results = new Map(blocks.filter((b) => b.type === 'tool_result').map((b) => [b.toolUseId, b]));
  return (
    <>
      {blocks.map((b, i) => {
        if (b.type === 'text') return <ReactMarkdown key={i} remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>{boldMentions(b.text, memberNames)}</ReactMarkdown>;
        if (b.type === 'tool_use') return <ToolCallRow key={i} use={b} result={results.get(b.id)} />;
        return null;
      })}
      {liveText !== undefined && (
        <div>
          {liveText ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{liveText}</ReactMarkdown> : null}
          <span className="caret" />
        </div>
      )}
    </>
  );
}

interface Props { group: MessageGroup; item: GroupItem; first: boolean; agent?: Agent; highlighted: boolean; memberNames?: string[] }

export default function MessageRow({ group, item, first, agent, highlighted, memberNames }: Props) {
  const mine = group.sender === 'user';
  const name = mine ? 'You' : agent?.name ?? 'Agent';
  const avatar = mine ? '🧑‍💻' : agent?.avatar ?? '🤖';
  return (
    <div id={`msg-${item.id}`} className={`msg-row ${first ? '' : 'cont'} ${highlighted ? 'highlight' : ''}`}>
      {first ? <div className="msg-avatar">{avatar}</div> : <div className="hover-time">{formatTime(item.createdAt)}</div>}
      <div className="msg-body">
        {first && (
          <div className="font-black leading-tight">
            {name}
            <span className="msg-time">{formatTime(item.createdAt)}</span>
            {item.costUsd != null && <span className="msg-time">${item.costUsd.toFixed(3)}</span>}
          </div>
        )}
        {!first && item.costUsd != null && <span className="msg-time float-right">${item.costUsd.toFixed(3)}</span>}
        <Blocks blocks={item.blocks} liveText={item.liveText} memberNames={memberNames} />
      </div>
    </div>
  );
}
