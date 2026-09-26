import { useEffect, useRef, useState } from 'react';
import type { Agent, ConversationMode } from 'shared';
import { activeMention, insertMention } from '../mentions.ts';
import { liveTurnsFor, useStore } from '../store.ts';
import MentionPopover from './MentionPopover.tsx';
import Icon from './Icon.tsx';
import EmojiPicker from './EmojiPicker.tsx';
import { composer, quoteText } from '../composer.ts';
import { imageMenu } from '../menus.ts';
import { openMenuAt } from '../menu.tsx';
import { ModeMenu } from './ModeSwitch.tsx';

/** `mode`/`onMode`: a channel's Work / Discuss mode, picked at the top right of the toolbar (DMs have none). */
interface Props { name: string; members: Agent[]; isGroup: boolean; mode?: ConversationMode; onMode?: (mode: ConversationMode) => void }

export default function Composer({ name, members, isGroup, mode, onMode }: Props) {
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const [selected, setSelected] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null); // the query the user escaped from
  const [images, setImages] = useState<string[]>([]); // pasted images as data: URLs
  const [emojiOpen, setEmojiOpen] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const emojiBtn = useRef<HTMLButtonElement>(null);
  const { send, activeId, liveTurns, error } = useStore();
  const live = activeId ? liveTurnsFor(liveTurns, activeId).length > 0 : false;
  const busy = live && !isGroup; // group posts queue up; direct chats wait for the reply

  const mention = isGroup ? activeMention(text, caret, members.map((m) => m.name)) : null;
  const candidates = mention && dismissed !== mention.query
    ? members.filter((m) => m.name.toLowerCase().startsWith(mention.query.toLowerCase()))
    : [];

  // Candidates can shrink under the highlight (a member removed meanwhile): keep it on a real row.
  const sel = Math.min(selected, Math.max(0, candidates.length - 1));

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
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(candidates[sel]); return; }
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

  /** Puts `prefix` at the start of every line the selection touches (lists, quotes). */
  const prefixLines = (prefix: string) => {
    const el = ta.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const start = text.lastIndexOf('\n', a - 1) + 1;
    const block = text.slice(start, b).split('\n').map((l, n) => (prefix === '1. ' ? `${n + 1}. ` : prefix) + l).join('\n');
    setText(text.slice(0, start) + block + text.slice(b));
    requestAnimationFrame(() => { el.focus(); const end = start + block.length; el.setSelectionRange(end, end); setCaret(end); });
  };

  /** Types `@` at the caret (with a space before it when needed) so the mention list opens straight away. */
  const startMention = () => {
    const el = ta.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const marker = a > 0 && !/\s/.test(text.charAt(a - 1)) ? ' @' : '@';
    setText(text.slice(0, a) + marker + text.slice(b));
    setDismissed(null); setSelected(0);
    const end = a + marker.length;
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(end, end); setCaret(end); });
  };

  const insertEmoji = (emoji: string) => { setEmojiOpen(false); wrap(emoji, ''); };

  const attach = (files: FileList | null) => {
    for (const f of [...(files ?? [])].filter((f) => f.type.startsWith('image/'))) {
      const r = new FileReader();
      r.onload = () => { if (typeof r.result === 'string') setImages((prev) => [...prev, r.result as string]); };
      r.readAsDataURL(f);
    }
  };

  // Menus elsewhere (Reply with quote, Mention) put text here.
  useEffect(() => {
    const focusEnd = (next: string) => requestAnimationFrame(() => { const el = ta.current; if (!el) return; el.focus(); el.setSelectionRange(next.length, next.length); setCaret(next.length); });
    composer.quote = (quoted) => setText((t) => { const next = `${quoteText(quoted)}\n${t}`; focusEnd(next); return next; });
    composer.mention = (agentName) => setText((t) => { const next = `${t}${t && !/\s$/.test(t) ? ' ' : ''}@${agentName} `; focusEnd(next); return next; });
    return () => { composer.quote = null; composer.mention = null; };
  }, []);

  const placeholder = busy ? `Wait for ${name} to finish…` : isGroup ? `Message ${name} (use @ to mention an agent)` : `Message ${name}`;

  return (
    <div className="shrink-0 relative">
      {error && <div className="text-xs px-5 pb-1" style={{ color: '#E01E5A' }}>{error}</div>}
      <MentionPopover candidates={candidates} selected={sel} onPick={pick} />
      <div className="composer">
        <div className="composer-tools">
          <button className="icon-btn" title="Bold" aria-label="Bold" onClick={() => wrap('**')}><Icon name="bold" size={16} /></button>
          <button className="icon-btn" title="Italic" aria-label="Italic" onClick={() => wrap('_')}><Icon name="italic" size={16} /></button>
          <button className="icon-btn" title="Strikethrough" aria-label="Strikethrough" onClick={() => wrap('~~')}><Icon name="strike" size={16} /></button>
          <span className="composer-sep" />
          <button className="icon-btn" title="Link" aria-label="Link" onClick={() => wrap('[', '](url)')}><Icon name="link" size={16} /></button>
          <button className="icon-btn" title="Numbered list" aria-label="Numbered list" onClick={() => prefixLines('1. ')}><Icon name="list-ol" size={16} /></button>
          <button className="icon-btn" title="Bulleted list" aria-label="Bulleted list" onClick={() => prefixLines('- ')}><Icon name="list-ul" size={16} /></button>
          <span className="composer-sep" />
          <button className="icon-btn" title="Quote" aria-label="Quote" onClick={() => prefixLines('> ')}><Icon name="quote" size={16} /></button>
          <button className="icon-btn" title="Code" aria-label="Inline code" onClick={() => wrap('`')}><Icon name="code" size={16} /></button>
          <button className="icon-btn" title="Code block" aria-label="Code block" onClick={() => wrap('\n```\n', '\n```\n')}><Icon name="code-block" size={16} /></button>
          {mode && onMode && <ModeMenu value={mode} onChange={onMode} />}
        </div>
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
              <div key={i} className="composer-thumb" onContextMenu={(e) => openMenuAt(e, imageMenu(src, `image-${i + 1}.png`, () => setImages((prev) => prev.filter((_, j) => j !== i))))}>
                <img src={src} alt={`Pasted image ${i + 1}`} />
                <button type="button" aria-label={`Remove image ${i + 1}`} title="Remove" onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
          </div>
        )}
        <div className="composer-bar">
          <input ref={file} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { attach(e.target.files); e.target.value = ''; }} />
          <button className="icon-btn composer-plus" title="Attach an image" aria-label="Attach an image" onClick={() => file.current?.click()}><Icon name="plus" size={18} /></button>
          <span className="relative inline-flex">
            <button ref={emojiBtn} className="icon-btn" title="Emoji" aria-label="Emoji" aria-haspopup="true" aria-expanded={emojiOpen} onClick={() => setEmojiOpen((o) => !o)}><Icon name="smile" size={18} /></button>
            {emojiOpen && <EmojiPicker anchor={emojiBtn} onPick={insertEmoji} onClose={() => setEmojiOpen(false)} />}
          </span>
          {isGroup && <button className="icon-btn" title="Mention" aria-label="Mention an agent" onClick={startMention}><Icon name="at" size={18} /></button>}
          <button className="send-btn" aria-label="Send" title="Send" onClick={() => void submit()} disabled={busy || (!text.trim() && !images.length)}><Icon name="send" size={16} filled /></button>
        </div>
      </div>
    </div>
  );
}
