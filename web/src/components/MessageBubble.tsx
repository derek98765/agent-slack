import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import type { Agent, MessageBlock, Sender } from 'shared';
import ToolCallRow from './ToolCallRow.tsx';

interface Props {
  sender: Sender;
  agent?: Agent;
  blocks: MessageBlock[];
  liveText?: string;
  costUsd?: number | null;
}

export function Blocks({ blocks, liveText }: { blocks: MessageBlock[]; liveText?: string }) {
  const results = new Map(blocks.filter((b) => b.type === 'tool_result').map((b) => [b.toolUseId, b]));
  return (
    <>
      {blocks.map((b, i) => {
        if (b.type === 'text') return <ReactMarkdown key={i} remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>{b.text}</ReactMarkdown>;
        if (b.type === 'tool_use') return <ToolCallRow key={i} use={b} result={results.get(b.id)} />;
        return null;
      })}
      {liveText ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{liveText}</ReactMarkdown> : null}
    </>
  );
}

export default function MessageBubble({ sender, agent, blocks, liveText, costUsd }: Props) {
  if (sender === 'system') {
    return <div className="text-center text-xs text-neutral-500 my-2">{blocks.map((b) => (b.type === 'text' ? b.text : '')).join(' ')}</div>;
  }
  const mine = sender === 'user';
  return (
    <div className={`flex gap-2 my-2 ${mine ? 'justify-end' : 'justify-start'}`}>
      {!mine && <div className="text-2xl w-8 text-center shrink-0">{agent?.avatar ?? '🤖'}</div>}
      <div className={`max-w-[75%] rounded-2xl px-4 py-2 prose-chat ${mine ? 'bg-blue-600 text-white' : 'bg-white border border-neutral-200'}`}>
        {!mine && <div className="text-xs font-semibold text-neutral-500 mb-1">{agent?.name ?? 'Agent'}{costUsd != null ? ` · $${costUsd.toFixed(3)}` : ''}</div>}
        <Blocks blocks={blocks} liveText={liveText} />
      </div>
    </div>
  );
}
