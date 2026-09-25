import { useEffect, useState } from 'react';
import type { ConversationUsage, ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import { cacheShareLabel, formatTokens } from '../format.ts';
import { useStore } from '../store.ts';

/** Tokens used in the conversation: totals, how much came from the prompt cache, and per agent the size of its current
 *  context against the point where the conversation gets summarized. Reloads when a reply lands. */
export default function UsagePanel({ conv }: { conv: ConversationWithMembers }) {
  const [data, setData] = useState<ConversationUsage | null>(null);
  const replies = useStore((s) => s.messages[conv.id]?.length ?? 0);
  useEffect(() => {
    let live = true;
    api.conversationUsage(conv.id).then((d) => { if (live) setData(d); }).catch(() => { /* the section stays empty */ });
    return () => { live = false; };
  }, [conv.id, replies]);
  if (!data || data.totals.turns === 0) return null;
  const t = data.totals;
  const name = (id: string) => conv.members.find((m) => m.id === id)?.name ?? 'Former member';
  return (
    <div className="p-5 space-y-2" style={{ borderTop: '1px solid var(--line)' }}>
      <div className="text-[14px] font-black">Usage</div>
      <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
        {t.turns} measured {t.turns === 1 ? 'turn' : 'turns'} · {formatTokens(t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens)} input tokens, {cacheShareLabel(t)} from the cache · {formatTokens(t.outputTokens)} output
        {t.costUsd > 0 && <> · ${t.costUsd.toFixed(3)}</>}
      </div>
      <div className="space-y-1.5">
        {data.byAgent.map((a) => {
          const pct = Math.min(100, Math.round((a.lastContextTokens / data.summaryThreshold) * 100));
          return (
            <div key={a.agentId} className="usage-row text-xs">
              <span className="truncate font-bold">{name(a.agentId)}</span>
              <span className="usage-bar" title={`Context now ${formatTokens(a.lastContextTokens)} tokens; the conversation is summarized at ${formatTokens(data.summaryThreshold)}`}>
                <span style={{ width: `${pct}%`, background: pct >= 80 ? '#ECB22E' : 'var(--accent)' }} />
              </span>
              <span style={{ color: 'var(--ink-muted)' }}>{formatTokens(a.lastContextTokens)} context · {cacheShareLabel(a)} cached{a.costUsd > 0 ? ` · $${a.costUsd.toFixed(3)}` : ''}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
