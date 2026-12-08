import { Button, Card, TextArea } from './ui/Controls.tsx';
import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ENGINES, switchLabel, type AgentHandover, type ConversationSummary, type ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import { errText } from '../dialog.tsx';
import { useSaver } from '../saveGroup.tsx';
import { formatWhen } from '../tasks.ts';
import { Skeleton, SkelBox, SkelLines } from './Skeleton.tsx';
import { useStore } from '../store.ts';

/** The Summary tab: what agents' old engines wrote when they switched (editable), then the rolling summary a fresh session
 *  starts from, read-only. With neither it says when there will be one. `active`: the tab is showing. */
export default function SummaryPanel({ conv, active }: { conv: ConversationWithMembers; active: boolean }) {
  const [summary, setSummary] = useState<ConversationSummary | null | undefined>(undefined);
  const [handovers, setHandovers] = useState<AgentHandover[]>([]);
  // A new divider or switch note in the transcript means a new summary.
  const dividers = useStore((s) => (s.messages[conv.id] ?? []).filter((m) => m.kind === 'summary' || m.kind === 'handover').length);
  useEffect(() => {
    if (!active) return;
    let live = true;
    Promise.all([api.summary(conv.id).then((r) => r.summary).catch(() => null), api.handovers(conv.id).catch(() => [])])
      .then(([s, h]) => { if (live) { setSummary(s); setHandovers(h); } });
    return () => { live = false; };
  }, [conv.id, dividers, active]);
  if (summary === undefined) {
    return (
      <SkelBox label="Loading summary…" className="details-stack">
        <div className="flex flex-col gap-5" aria-hidden><Skeleton h={14} w={144} /><SkelLines lines={4} /><SkelLines lines={3} seed={3} /></div>
      </SkelBox>
    );
  }
  if (!summary && !handovers.length) {
    return (
      <div className="details-stack">
        <div className="empty col">
          <div className="empty-title">No summary yet</div>
          <div className="empty-text">When this conversation gets long, an agent writes a summary here. Fresh sessions start from it plus the last few messages, instead of the whole transcript.</div>
        </div>
      </div>
    );
  }
  const by = conv.members.find((m) => m.id === summary?.agentId)?.name;
  return (
    <div className="details-stack">
      {handovers.map((h) => (
        <Handover key={h.agentId} handover={h} main={conv.kind === 'group'} name={conv.members.find((m) => m.id === h.agentId)?.name ?? 'Former member'}
          onSaved={(text, updatedAt) => setHandovers((all) => all.map((x) => (x.agentId === h.agentId ? { ...x, text, updatedAt } : x)))} />
      ))}
      {summary && (
        <Card appearance="details">
          {handovers.length > 0 && <div className="details-card-title">The conversation so far</div>}
          <div className="text-xs text-ink-muted mb-3">
            Written {by ? `by ${by} ` : ''}{formatWhen(summary.updatedAt)}. Fresh sessions start from this plus the last few messages.
          </div>
          <div className="msg-body details-summary"><ReactMarkdown remarkPlugins={[remarkGfm]}>{summary.text}</ReactMarkdown></div>
        </Card>
      )}
    </div>
  );
}

/** One agent's summary from its last engine switch: read it, or edit it in place. An unsaved edit counts for the page's
 *  Save changes and its discard question. `main`: Save here is the only one in view (a DM's page has Save changes beside it). */
function Handover({ handover: h, name, main, onSaved }: { handover: AgentHandover; name: string; main: boolean; onSaved: (text: string, updatedAt: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Saving or cancelling takes the text box away: the focus goes back to Edit, where it came from.
  const editButton = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  useEffect(() => { if (draft === null && back.current) { back.current = false; editButton.current?.focus(); } }, [draft]);
  const dirty = draft !== null && draft !== h.text;
  const save = async () => {
    if (draft === null) return;
    if (!draft.trim()) throw new Error('The summary is empty. Write something, or cancel the edit.');
    const saved = await api.putHandover(h.conversationId, h.agentId, draft);
    onSaved(saved.text, saved.updatedAt);
    setDraft(null);
  };
  useSaver(`handover-${h.conversationId}-${h.agentId}`, { dirty, save });
  const submit = async () => {
    if (saving) return;
    setSaving(true); setError(null);
    try { back.current = true; await save(); } catch (e) { back.current = false; setError(errText(e)); } finally { setSaving(false); }
  };
  const label = `${name}'s switch ${switchLabel(h.fromEngine, h.toEngine)}`;
  return (
    <Card appearance="details">
      <div className="details-card-title">
        <span className="min-w-0">{label}</span>
        {draft === null && <Button compact ref={editButton} type="button" onClick={() => { setError(null); setDraft(h.text); }}>Edit</Button>}
      </div>
      <div className="text-xs text-ink-muted mb-3">
        Written by {ENGINES[h.fromEngine].short} {formatWhen(h.createdAt)}{h.updatedAt !== h.createdAt ? `, edited ${formatWhen(h.updatedAt)}` : ''}. {h.read
          ? `${name} has already started from this, so an edit only counts if it starts fresh again.`
          : `${name} starts from this the next time it replies here.`}
      </div>
      {draft === null
        ? <div className="msg-body details-summary"><ReactMarkdown remarkPlugins={[remarkGfm]}>{h.text}</ReactMarkdown></div>
        : <>
          <TextArea rows={16} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus aria-label={label} />
          {error && <div className="text-ui text-danger mt-2" role="alert">{error}</div>}
          <div className="flex gap-2 justify-end mt-3">
            <Button type="button" disabled={saving} onClick={() => { back.current = true; setDraft(null); setError(null); }}>Cancel</Button>
            <Button type="button" className={`${main ? 'primary' : ''}`} disabled={!dirty} aria-disabled={saving} onClick={() => void submit()}>{saving ? 'Saving…' : 'Save summary'}</Button>
          </div>
        </>}
    </Card>
  );
}
