import { Button } from './ui/Controls.tsx';
import { useState } from 'react';
import { appToolOf, type Agent, type Approval } from 'shared';
import type { Decision } from '../api.ts';
import { useStore } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';

/** The one field worth showing up front: the command, the path, the pattern... Everything else goes under "Full input". */
function headline(input: Record<string, unknown>): string | null {
  const v = input.command ?? input.file_path ?? input.notebook_path ?? input.pattern ?? input.url ?? input.query;
  return typeof v === 'string' ? v : null;
}

export default function ApprovalCard({ approval, agent }: { approval: Approval; agent?: Agent }) {
  const decide = useStore((s) => s.decide);
  const [busy, setBusy] = useState(false);
  const input = (approval.input && typeof approval.input === 'object' ? approval.input : {}) as Record<string, unknown>;
  // The Assistant's app tools read as what they do: "Remove an agent", then agent: Code Reviewer.
  const appTool = appToolOf(approval.toolName);
  const main = appTool ? Object.entries(input).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n') || null : headline(input);
  const full = JSON.stringify(input, null, 2);
  const act = async (d: Decision) => { setBusy(true); try { await decide(approval.id, d); } finally { setBusy(false); } };

  return (
    <div className="msg-row" id={`approval-${approval.id}`}>
      <AgentAvatar agent={agent} />
      <div className="msg-body">
        <div className="approval-card" role="group" aria-label={`Approval request from ${agent?.name ?? 'agent'}`}>
          <div className="text-sm"><b>{agent?.name ?? 'Agent'}</b> {appTool ? <>wants to: <b>{appTool.label}</b></> : <>wants to run <code>{approval.toolName}</code></>}</div>
          <pre>{main ?? full}</pre>
          {main && !appTool && Object.keys(input).length > 1 && (
            <details className="text-xs"><summary className="text-ink-muted cursor-pointer">Full input</summary><pre>{full}</pre></details>
          )}
          <div className="flex gap-2 pt-1">
            <Button appearance="primary" disabled={busy} onClick={() => void act('allow')}>Allow</Button>
            <Button disabled={busy} onClick={() => void act('always')} data-tip="Allow this and remember a rule for it on the agent">Always allow</Button>
            <Button appearance="danger" disabled={busy} onClick={() => void act('deny')}>Deny</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
