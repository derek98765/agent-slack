import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ConversationSummary, ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import { formatWhen } from '../tasks.ts';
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
  if (summary === undefined) return <div className="details-stack"><div className="text-ui text-ink-muted">Loading summary…</div></div>;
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
