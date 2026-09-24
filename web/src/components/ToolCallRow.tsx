import { useState } from 'react';
import type { MessageBlock } from 'shared';

type ToolUse = Extract<MessageBlock, { type: 'tool_use' }>;
type ToolResult = Extract<MessageBlock, { type: 'tool_result' }>;

function summarize(t: ToolUse): string {
  const i = (t.input ?? {}) as Record<string, unknown>;
  const first = i.command ?? i.file_path ?? i.pattern ?? i.query ?? i.url ?? i.description ?? '';
  return `${t.name}${first ? `  ${String(first).slice(0, 80)}` : ''}`;
}

export default function ToolCallRow({ use, result }: { use: ToolUse; result?: ToolResult }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="my-1 text-sm border border-neutral-200 rounded-lg bg-neutral-50">
      <button onClick={() => setOpen(!open)} className="w-full text-left px-3 py-1.5 flex items-center gap-2 font-mono">
        <span className="text-neutral-400">{open ? '▾' : '▸'}</span>
        <span className="truncate">{summarize(use)}</span>
        <span className="ml-auto text-xs">{result ? (result.isError ? '❌' : '✓') : '…'}</span>
      </button>
      {open && (
        <div className="px-3 pb-2 space-y-2">
          <pre className="text-xs whitespace-pre-wrap break-all bg-white p-2 rounded border border-neutral-200">{JSON.stringify(use.input, null, 2)}</pre>
          {result && (
            <pre className="text-xs whitespace-pre-wrap break-all bg-white p-2 rounded border border-neutral-200 max-h-64 overflow-auto">{result.content}</pre>
          )}
        </div>
      )}
    </div>
  );
}
