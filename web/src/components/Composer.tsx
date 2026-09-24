import { useRef, useState } from 'react';
import { useStore } from '../store.ts';

export default function Composer({ name }: { name: string }) {
  const [text, setText] = useState('');
  const ta = useRef<HTMLTextAreaElement>(null);
  const { send, activeId, liveTurns, error } = useStore();
  const busy = activeId ? Boolean(liveTurns[activeId]) : false;

  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setText('');
    await send(t);
  };

  /** Wraps the current selection (or inserts a marker) the way Slack's B / I / code buttons do. */
  const wrap = (left: string, right = left) => {
    const el = ta.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const next = text.slice(0, a) + left + text.slice(a, b) + right + text.slice(b);
    setText(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + left.length, b + left.length); });
  };

  return (
    <div className="shrink-0">
      {error && <div className="text-xs px-5 pb-1" style={{ color: '#E01E5A' }}>{error}</div>}
      <div className="composer">
        <textarea
          ref={ta}
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
          placeholder={busy ? `${name.replace(/^#/, '')} is typing…` : `Message ${name}`}
          aria-label="Message"
        />
        <div className="composer-bar">
          <button className="icon-btn font-black" title="Bold" onClick={() => wrap('**')}>B</button>
          <button className="icon-btn italic font-serif" title="Italic" onClick={() => wrap('_')}>I</button>
          <button className="icon-btn line-through" title="Strikethrough" onClick={() => wrap('~~')}>S</button>
          <button className="icon-btn font-mono" title="Code" onClick={() => wrap('`')}>{'</>'}</button>
          <button className="icon-btn font-mono" title="Code block" onClick={() => wrap('\n```\n', '\n```\n')}>▤</button>
          <span className="w-px h-5 mx-1" style={{ background: 'var(--line)' }} />
          <button className="icon-btn" title="Mention" onClick={() => wrap('@', '')}>@</button>
          <button className="icon-btn" title="Emoji" onClick={() => wrap('🙂', '')}>☺</button>
          <button className="send-btn" onClick={() => void submit()} disabled={busy || !text.trim()}>➤</button>
        </div>
      </div>
    </div>
  );
}
