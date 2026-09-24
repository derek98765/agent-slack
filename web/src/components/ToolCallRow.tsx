import { useState } from 'react';
import type { MessageBlock } from 'shared';

type ToolUse = Extract<MessageBlock, { type: 'tool_use' }>;
type ToolResult = Extract<MessageBlock, { type: 'tool_result' }>;

function summarize(t: ToolUse): string {
  const i = (t.input ?? {}) as Record<string, unknown>;
  const first = i.command ?? i.file_path ?? i.pattern ?? i.query ?? i.url ?? i.description ?? '';
  return `${t.name}${first ? `  ${String(first).slice(0, 90)}` : ''}`;
}

export default function ToolCallRow({ use, result }: { use: ToolUse; result?: ToolResult }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="tool-row">
      <button onClick={() => setOpen(!open)}>
        <span style={{ color: 'var(--ink-muted)' }}>{open ? '▾' : '▸'}</span>
        <span className="truncate">{summarize(use)}</span>
        <span className="ml-auto text-xs">{result ? (result.isError ? '❌' : '✓') : '…'}</span>
      </button>
      {open && (
        <div className="px-2.5 pb-2.5 space-y-2">
          <pre>{JSON.stringify(use.input, null, 2)}</pre>
          {result && <pre>{result.content}</pre>}
        </div>
      )}
    </div>
  );
}
