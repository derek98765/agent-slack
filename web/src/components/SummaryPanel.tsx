import { useEffect, useState } from 'react';
import type { ConversationSummary, ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import { formatWhen } from '../tasks.ts';
import { useSaver } from '../saveGroup.tsx';
import { useStore } from '../store.ts';

/** The rolling summary, once the conversation has one: what a fresh session starts from. Editable; the edit saves with
 *  the Details button and applies to the next fresh session. */
export default function SummaryPanel({ conv }: { conv: ConversationWithMembers }) {
  const [summary, setSummary] = useState<ConversationSummary | null>(null);
  const [text, setText] = useState('');
  // A new divider in the transcript means a new summary.
  const dividers = useStore((s) => (s.messages[conv.id] ?? []).filter((m) => m.kind === 'summary').length);
  useEffect(() => {
    let live = true;
    api.summary(conv.id).then(({ summary: s }) => { if (live) { setSummary(s); setText(s?.text ?? ''); } }).catch(() => { /* nothing to show */ });
    return () => { live = false; };
  }, [conv.id, dividers]);
  const dirty = !!summary && text !== summary.text;
  useSaver(`summary-${conv.id}`, {
    dirty,
    check: () => (dirty && !text.trim() ? 'The summary cannot be empty.' : null),
    save: async () => { const { summary: s } = await api.putSummary(conv.id, text); setSummary(s); },
  });
  if (!summary) return null;
  const by = conv.members.find((m) => m.id === summary.agentId)?.name;
  return (
    <div className="p-5 space-y-2" style={{ borderTop: '1px solid var(--line)' }}>
      <div className="text-[14px] font-black">Summary</div>
      <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
        Written {by ? `by ${by} ` : ''}{formatWhen(summary.createdAt)}{summary.updatedAt !== summary.createdAt ? `, edited ${formatWhen(summary.updatedAt)}` : ''}. When a session gets too long, the agent starts fresh from this plus the last few messages instead of the whole transcript. Edits apply to the next fresh session.
      </div>
      <textarea className="field font-mono h-56 text-[13px]" value={text} onChange={(e) => setText(e.target.value)} aria-label="Conversation summary" />
    </div>
  );
}
