import { Button, IconButton, Pill } from './ui/Controls.tsx';
import { useState, type ReactNode } from 'react';
import type { Reaction } from 'shared';
import { composer } from '../composer.ts';
import { errText, tell } from '../dialog.tsx';
import { copyText } from '../menu.tsx';
import { useStore } from '../store.ts';
import Icon from './Icon.tsx';

const FACES: Record<Reaction, { emoji: string; label: string; undo: string }> = {
  like: { emoji: '👍', label: 'Like', undo: 'Remove like' },
  dislike: { emoji: '💩', label: 'Dislike', undo: 'Remove dislike' },
};

const save = (conversationId: string, messageId: string, reaction: Reaction | null) =>
  void useStore.getState().setReaction(conversationId, messageId, reaction).catch((e: unknown) => tell(errText(e), "Couldn't save your reaction"));

interface Props {
  conversationId: string; messageId: string; reaction: Reaction | null;
  /** What Copy copies and Reply quotes: the whole message. A message with none (a picture) has neither button. */
  text: string;
  /** The text selected in the message, if any: Reply quotes only that. */
  selection: () => string;
  /** An archived channel: only copying is left. */
  readOnly: boolean;
  onActivity?: (button: HTMLButtonElement) => void;
}

/** The small bar at a message's top right, shown on hover or focus. One Tab stop per message: ← → move inside it. */
export default function MessageActions({ conversationId, messageId, reaction, text, selection, readOnly, onActivity }: Props) {
  const [at, setAt] = useState(0);
  const react = (r: Reaction) => ({
    key: r, label: FACES[r].label, tip: reaction === r ? FACES[r].undo : FACES[r].label, pressed: reaction === r, face: FACES[r].emoji,
    run: () => save(conversationId, messageId, reaction === r ? null : r),
  });
  // An action with no face is a word button (View activity); the rest are icon buttons.
  const actions: { key: string; label: string; tip: string | undefined; pressed: boolean | undefined; face: ReactNode | null; run: (button: HTMLButtonElement) => void }[] = [
    ...(readOnly ? [] : [react('like'), react('dislike')]),
    ...(text ? [{ key: 'copy', label: 'Copy text', tip: 'Copy text', pressed: undefined, face: <Icon name="copy" size={16} />, run: () => void copyText(text, 'Text copied') }] : []),
    ...(text && !readOnly ? [{ key: 'reply', label: 'Reply with quote', tip: 'Reply with quote', pressed: undefined, face: <Icon name="reply" size={16} />, run: () => composer.quote?.(selection() || text) }] : []),
    // A word, not an icon: a terminal glyph didn't say what it opens.
    ...(onActivity ? [{ key: 'activity', label: 'View activity', tip: undefined, pressed: undefined, face: null, run: onActivity }] : []),
  ];
  if (!actions.length) return null;
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const i = Math.min(at, actions.length - 1);
    const to = e.key === 'ArrowRight' ? (i + 1) % actions.length : e.key === 'ArrowLeft' ? (i || actions.length) - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? actions.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    e.currentTarget.querySelectorAll('button')[to].focus();
  };
  return (
    <div className="msg-actions-track">
      {/* Pressing a button keeps the text selected in the message, and the focus in the message box. */}
      <div className="msg-actions" role="toolbar" aria-label="Message actions" onKeyDown={onKeyDown} onMouseDown={(e) => e.preventDefault()}>
        {actions.map((a, i) => a.face === null ? (
          <Button key={a.key} type="button" appearance="plain" className="msg-actions-text"
            tabIndex={i === Math.min(at, actions.length - 1) ? 0 : -1} onFocus={() => setAt(i)} onClick={(e) => a.run(e.currentTarget)}>{a.label}</Button>
        ) : (
          <IconButton key={a.key} type="button" data-tip={a.tip ?? a.label} aria-label={a.label} aria-pressed={a.pressed}
            tabIndex={i === Math.min(at, actions.length - 1) ? 0 : -1} onFocus={() => setAt(i)} onClick={(e) => a.run(e.currentTarget)}>{a.face}</IconButton>
        ))}
      </div>
    </div>
  );
}

/** The 👍 or 💩 under a message. A click takes it off. */
export function ReactionPill({ conversationId, messageId, reaction, readOnly }: Pick<Props, 'conversationId' | 'messageId' | 'readOnly'> & { reaction: Reaction }) {
  const { emoji, label, undo } = FACES[reaction];
  if (readOnly) return <Pill className="framed reaction" role="img" aria-label={label}>{emoji}</Pill>;
  return (
    <Button appearance="plain" type="button" className="pill framed reaction" data-tip={undo} aria-label={undo}
      onClick={(e) => {
        // By keyboard: the pill goes away, so the focus moves to the message's bar.
        if (e.detail === 0) e.currentTarget.closest('.msg-wrap')?.querySelector<HTMLElement>('.msg-actions [tabindex="0"]')?.focus();
        save(conversationId, messageId, null);
      }}>{emoji}</Button>
  );
}
