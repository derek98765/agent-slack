import { useState } from 'react';
import type { SessionReviewBlock } from 'shared';
import { api } from '../api.ts';
import { errText } from '../dialog.tsx';
import { linkTo } from '../nav.ts';
import { useStore } from '../store.ts';
import { Button, Pill } from './ui/Controls.tsx';
import { Checkbox } from './ui/Checkbox.tsx';

const areas = { general: 'General', design: 'Design', qa: 'QA', others: 'Other' };

export default function SessionReviewCard({ messageId, review }: { messageId: string; review: SessionReviewBlock }) {
  const [selected, setSelected] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = review.status === 'pending';
  const applied = new Set(review.appliedLessonIds);
  const submit = async (lessonIds: string[]) => {
    if (busy || !pending) return;
    setBusy(true);
    setError(null);
    try {
      const { message } = await api.approveSessionReview(messageId, lessonIds);
      useStore.getState().handle({ type: 'message.updated', message });
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };

  return (
    <section className="ask-card" aria-label="Session review">
      <div className="qc-meta">
        <span>Session review</span>
        <Pill className={pending ? 'accent' : 'success'}>{pending ? 'Ready for your review' : 'Reviewed'}</Pill>
      </div>
      <a className="link-btn break-words" href={linkTo(review.conversationId)}>{review.conversationTitle}</a>
      {review.lessons.length ? (
        <ul className="mt-3 space-y-3">
          {review.lessons.map((lesson) => (
            <li key={lesson.id} className="border-t border-line pt-3">
              <div className="flex flex-wrap gap-2 items-center text-xs text-ink-muted">
                <Pill className="framed">{areas[lesson.area]}</Pill>
                <span>{lesson.target.label}</span>
                {!pending && <span>{applied.has(lesson.id) ? 'Kept' : 'Skipped'}</span>}
              </div>
              {pending ? (
                <label className="mt-2 flex items-start gap-2 text-ui font-bold">
                  <Checkbox className="mt-1" disabled={busy} checked={selected.has(lesson.id)}
                    onChange={(e) => {
                      const checked = e.currentTarget.checked;
                      setSelected((previous) => {
                        const next = new Set(previous);
                        if (checked) next.add(lesson.id); else next.delete(lesson.id);
                        return next;
                      });
                    }} />
                  <span>{lesson.text}</span>
                </label>
              ) : <p className="mt-2 text-ui font-bold">{lesson.text}</p>}
              <p className="mt-1 text-xs text-ink-muted">{lesson.reason}</p>
              {lesson.target.files.length > 0 && (
                <ul className="mt-1 font-mono text-2xs text-ink-muted break-all">
                  {lesson.target.files.map((file) => <li key={file}>{file}</li>)}
                </ul>
              )}
              {lesson.sourceMessageIds.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-2 text-xs">
                  {lesson.sourceMessageIds.map((id, i) => (
                    <a className="link-btn" key={id} href={linkTo(review.conversationId, id)}>
                      {lesson.sourceMessageIds.length === 1 ? 'Source message' : `Source message ${i + 1}`}
                    </a>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-ui text-ink-muted">No lessons worth keeping.</p>}
      {pending && <div className="mt-4 flex flex-wrap gap-2 justify-end">
        <Button type="button" compact disabled={busy} onClick={() => void submit([])}>Keep none</Button>
        <Button type="button" appearance="primary" compact disabled={busy || !selected.size} onClick={() => void submit([...selected])}>
          {busy ? 'Saving…' : 'Keep selected'}
        </Button>
      </div>}
      {error && <p className="mt-2 text-xs text-danger" role="alert">{error}</p>}
    </section>
  );
}
