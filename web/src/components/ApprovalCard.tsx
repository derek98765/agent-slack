import { useState } from 'react';
import type { Agent, Approval } from 'shared';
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
  const main = headline(input);
  const full = JSON.stringify(input, null, 2);
  const act = async (d: Decision) => { setBusy(true); try { await decide(approval.id, d); } finally { setBusy(false); } };

  return (
    <div className="msg-row" id={`approval-${approval.id}`}>
      <AgentAvatar agent={agent} />
      <div className="msg-body">
        <div className="approval-card" role="group" aria-label={`Approval request from ${agent?.name ?? 'agent'}`}>
          <div className="text-[15px]"><b>{agent?.name ?? 'Agent'}</b> wants to run <code>{approval.toolName}</code></div>
          <pre>{main ?? full}</pre>
          {main && Object.keys(input).length > 1 && (
            <details className="text-[13px]"><summary style={{ color: 'var(--ink-muted)', cursor: 'pointer' }}>Full input</summary><pre>{full}</pre></details>
          )}
          <div className="flex gap-2 pt-1">
            <button className="btn primary" disabled={busy} onClick={() => void act('allow')}>Allow</button>
            <button className="btn" disabled={busy} onClick={() => void act('always')} title="Allow this and remember a rule for it on the agent">Always allow</button>
            <button className="btn danger" disabled={busy} onClick={() => void act('deny')}>Deny</button>
          </div>
        </div>
      </div>
    </div>
  );
}
