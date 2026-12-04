import { Button } from './ui/Controls.tsx';
import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { summarizeCalls, type ToolCall, type ToolStep } from '../format.ts';
import Icon from './Icon.tsx';
import { openMenuAt } from '../menu.tsx';
import { toolMenu } from '../menus.ts';

function summarize({ use }: ToolCall): string {
  const i = (use.input ?? {}) as Record<string, unknown>;
  const first = i.command ?? i.file_path ?? i.pattern ?? i.query ?? i.url ?? i.description ?? '';
  return `${use.name}${first ? `  ${String(first).slice(0, 90)}` : ''}`;
}

const status = (c: ToolCall) => (c.result ? (c.result.isError ? <Icon name="x-circle" size={13} /> : <Icon name="check" size={13} />) : '…');

/** One tool call: its name and main argument, expandable to the full input and output. */
export function ToolCallRow({ call }: { call: ToolCall }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="tool-row" onContextMenu={(e) => openMenuAt(e, toolMenu(call.use.input, call.result?.content))}>
      <Button appearance="plain" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="text-ink-muted"><Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} /></span>
        <span className="truncate">{summarize(call)}</span>
        <span className="ml-auto text-xs">{status(call)}</span>
      </Button>
      {open && (
        <div className="px-2.5 pb-2.5 space-y-2">
          <pre>{JSON.stringify(call.use.input, null, 2)}</pre>
          {call.result && <pre>{call.result.content}</pre>}
        </div>
      )}
    </div>
  );
}

/** A run of tool calls, collapsed to one line ("Ran 3 commands, read 2 files"). "Show details" opens each call, with the
 *  text the agent wrote between them (folded out of the chat, stage 38) in order. */
export default function ToolCallGroup({ calls, steps = calls.map((call) => ({ kind: 'call', call })) }: { calls: ToolCall[]; steps?: ToolStep[] }) {
  const [open, setOpen] = useState(false);
  const running = calls.some((c) => !c.result);
  const failed = calls.filter((c) => c.result?.isError).length;
  return (
    <div className="tool-group">
      <Button appearance="plain" className="tool-group-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span><Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} /></span>
        <span className="truncate">{summarizeCalls(calls)}{running ? '…' : ''}</span>
        {failed > 0 && <span className="text-xs text-danger">{failed} failed</span>}
        <span className="tool-group-more">{open ? 'Hide details' : 'Show details'}</span>
      </Button>
      {open && (
        <div className="pl-4">
          {steps.map((s, i) => (s.kind === 'call'
            ? <ToolCallRow key={s.call.use.id} call={s.call} />
            : <div key={`t${i}`} className="tool-note"><ReactMarkdown remarkPlugins={[remarkGfm]}>{s.text}</ReactMarkdown></div>))}
        </div>
      )}
    </div>
  );
}
