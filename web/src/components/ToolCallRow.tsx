import { useState } from 'react';
import { summarizeCalls, type ToolCall } from '../format.ts';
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
function ToolCallRow({ call }: { call: ToolCall }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="tool-row" onContextMenu={(e) => openMenuAt(e, toolMenu(call.use.input, call.result?.content))}>
      <button onClick={() => setOpen(!open)}>
        <span style={{ color: 'var(--ink-muted)' }}><Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} /></span>
        <span className="truncate">{summarize(call)}</span>
        <span className="ml-auto text-xs">{status(call)}</span>
      </button>
      {open && (
        <div className="px-2.5 pb-2.5 space-y-2">
          <pre>{JSON.stringify(call.use.input, null, 2)}</pre>
          {call.result && <pre>{call.result.content}</pre>}
        </div>
      )}
    </div>
  );
}

/** A run of back-to-back tool calls, collapsed to one line ("Ran 3 commands, read 2 files"); expand to see each call. */
export default function ToolCallGroup({ calls }: { calls: ToolCall[] }) {
  const [open, setOpen] = useState(false);
  const running = calls.some((c) => !c.result);
  const failed = calls.filter((c) => c.result?.isError).length;
  return (
    <div className="tool-group">
      <button className="tool-group-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span><Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} /></span>
        <span className="truncate">{summarizeCalls(calls)}{running ? '…' : ''}</span>
        {failed > 0 && <span className="text-xs" style={{ color: '#E01E5A' }}>{failed} failed</span>}
      </button>
      {open && <div className="pl-4">{calls.map((c) => <ToolCallRow key={c.use.id} call={c} />)}</div>}
    </div>
  );
}
