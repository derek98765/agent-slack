import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ConversationSummary, ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import { formatWhen } from '../tasks.ts';
import { Skeleton, SkelBox, SkelLines } from './Skeleton.tsx';
import { useStore } from '../store.ts';

/** The Summary tab: the rolling summary a fresh session starts from, read-only. Before the conversation first gets long
 *  there is none, and the tab says so. */
export default function SummaryPanel({ conv }: { conv: ConversationWithMembers }) {
  const [summary, setSummary] = useState<ConversationSummary | null | undefined>(undefined);
  // A new divider in the transcript means a new summary.
  const dividers = useStore((s) => (s.messages[conv.id] ?? []).filter((m) => m.kind === 'summary').length);
  useEffect(() => {
    let live = true;
    api.summary(conv.id).then(({ summary: s }) => { if (live) setSummary(s); }).catch(() => { if (live) setSummary(null); });
    return () => { live = false; };
  }, [conv.id, dividers]);
  if (summary === undefined) {
    return (
      <SkelBox label="Loading summary…" className="details-stack">
        <div className="flex flex-col gap-5" aria-hidden><Skeleton h={15} w={160} /><SkelLines lines={4} /><SkelLines lines={3} seed={3} /></div>
      </SkelBox>
    );
  }
  if (!summary) {
    return (
      <div className="details-stack">
        <div className="empty col">
          <div className="empty-title">No summary yet</div>
          <div className="empty-text">When this conversation gets long, an agent writes a summary here. Fresh sessions start from it plus the last few messages, instead of the whole transcript.</div>
        </div>
      </div>
    );
  }
  const by = conv.members.find((m) => m.id === summary.agentId)?.name;
  return (
    <div className="details-stack">
      <div className="details-card">
        <div className="text-xs text-ink-muted mb-3">
          Written {by ? `by ${by} ` : ''}{formatWhen(summary.updatedAt)}. Fresh sessions start from this plus the last few messages.
        </div>
        <div className="msg-body details-summary"><ReactMarkdown remarkPlugins={[remarkGfm]}>{summary.text}</ReactMarkdown></div>
      </div>
    </div>
  );
}
