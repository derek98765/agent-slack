import { useRef, useState } from 'react';
import type { Agent } from 'shared';
import { activeMention, insertMention } from '../mentions.ts';
import { liveTurnsFor, useStore } from '../store.ts';
import MentionPopover from './MentionPopover.tsx';

interface Props { name: string; members: Agent[]; isGroup: boolean }

export default function Composer({ name, members, isGroup }: Props) {
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const [selected, setSelected] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null); // the query the user escaped from
  const [images, setImages] = useState<string[]>([]); // pasted images as data: URLs
  const ta = useRef<HTMLTextAreaElement>(null);
  const { send, activeId, liveTurns, error, hint } = useStore();
  const live = activeId ? liveTurnsFor(liveTurns, activeId).length > 0 : false;
  const busy = live && !isGroup; // group posts queue up; direct chats wait for the reply

  const mention = isGroup ? activeMention(text, caret, members.map((m) => m.name)) : null;
  const candidates = mention && dismissed !== mention.query
    ? members.filter((m) => m.name.toLowerCase().startsWith(mention.query.toLowerCase()))
    : [];

  const syncCaret = () => setCaret(ta.current?.selectionStart ?? 0);
  const onChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => { setText(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); setSelected(0); setDismissed(null); };

  const pick = (a: Agent) => {
    if (!mention) return;
    const next = insertMention(text, mention.start, caret, a.name);
    setText(next.text);
    requestAnimationFrame(() => { ta.current?.focus(); ta.current?.setSelectionRange(next.caret, next.caret); setCaret(next.caret); });
  };

  const submit = async () => {
    const t = text.trim();
    if ((!t && !images.length) || busy) return;
    const imgs = images;
    setText(''); setImages([]);
    if (!(await send(t, imgs))) { setText(t); setImages(imgs); }
  };

  /** Cmd+V with an image on the clipboard (a screenshot, a copied image) attaches it; plain text pastes as usual. */
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...e.clipboardData.items].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).filter((f): f is File => !!f);
    if (!files.length) return;
    e.preventDefault();
    for (const f of files) {
      const r = new FileReader();
      r.onload = () => { if (typeof r.result === 'string') setImages((prev) => [...prev, r.result as string]); };
      r.readAsDataURL(f);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (candidates.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelected((s) => (s + 1) % candidates.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSelected((s) => (s - 1 + candidates.length) % candidates.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(candidates[selected]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setDismissed(mention?.query ?? ''); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); }
  };

  /** Wraps the current selection (or inserts a marker) the way Slack's B / I / code buttons do. */
  const wrap = (left: string, right = left) => {
    const el = ta.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const next = text.slice(0, a) + left + text.slice(a, b) + right + text.slice(b);
    setText(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + left.length, b + left.length); setCaret(a + left.length); });
  };

  const placeholder = busy ? `Wait for ${name} to finish…` : isGroup ? `Message ${name} (use @ to mention an agent)` : `Message ${name}`;

  return (
    <div className="shrink-0 relative">
      {error && <div className="text-xs px-5 pb-1" style={{ color: '#E01E5A' }}>{error}</div>}
      {!error && hint && isGroup && <div className="text-xs px-5 pb-1" style={{ color: 'var(--ink-muted)' }}>{hint}</div>}
      <MentionPopover candidates={candidates} selected={selected} onPick={pick} />
      <div className="composer">
        <textarea
          ref={ta}
          rows={2}
          value={text}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onKeyUp={syncCaret}
          onClick={syncCaret}
          onSelect={syncCaret}
          placeholder={placeholder}
          aria-label="Message"
        />
        {images.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pb-2">
            {images.map((src, i) => (
              <div key={i} className="composer-thumb">
                <img src={src} alt={`Pasted image ${i + 1}`} />
                <button type="button" aria-label={`Remove image ${i + 1}`} title="Remove" onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
          </div>
        )}
        <div className="composer-bar">
          <button className="icon-btn font-black" title="Bold" aria-label="Bold" onClick={() => wrap('**')}>B</button>
          <button className="icon-btn italic font-serif" title="Italic" aria-label="Italic" onClick={() => wrap('_')}>I</button>
          <button className="icon-btn line-through" title="Strikethrough" aria-label="Strikethrough" onClick={() => wrap('~~')}>S</button>
          <button className="icon-btn font-mono" title="Code" aria-label="Inline code" onClick={() => wrap('`')}>{'</>'}</button>
          <button className="icon-btn font-mono" title="Code block" aria-label="Code block" onClick={() => wrap('\n```\n', '\n```\n')}>▤</button>
          <span className="w-px h-5 mx-1" style={{ background: 'var(--line)' }} />
          <button className="icon-btn" title="Mention" aria-label="Mention an agent" onClick={() => wrap('@', '')}>@</button>
          <button className="icon-btn" title="Emoji" aria-label="Emoji" onClick={() => wrap('🙂', '')}>☺</button>
          <button className="send-btn" aria-label="Send" onClick={() => void submit()} disabled={busy || (!text.trim() && !images.length)}>➤</button>
        </div>
      </div>
    </div>
  );
}
