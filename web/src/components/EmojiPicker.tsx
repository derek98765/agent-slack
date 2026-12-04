import { Button } from './ui/Controls.tsx';
import { useEffect, useRef } from 'react';

const EMOJI = [
  '😀', '😄', '😂', '🙂', '😉', '😊', '😍', '🤔', '😅', '😬', '😎', '🥳',
  '😢', '😡', '🤯', '😴', '🙏', '👍', '👎', '👏', '🙌', '💪', '👀', '🤝',
  '✅', '❌', '⚠️', '❓', '💡', '🔥', '🚀', '🎉', '✨', '⭐', '❤️', '💯',
  '🐛', '🔧', '📝', '📌', '📦', '🧪', '🔒', '⏳', '☕', '🍕', '🌴', '🤖',
];

/** A small popover (not a modal) of common emoji above the composer's smiley button. Esc or a click outside closes it. */
export default function EmojiPicker({ onPick, onClose, anchor }: { onPick: (emoji: string) => void; onClose: () => void; anchor: React.RefObject<HTMLElement | null> }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    // Capture phase, so it runs before React handles the click; the smiley button toggles the picker itself.
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !anchor.current?.contains(t)) close.current();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey); };
  }, [anchor]);

  return (
    <div ref={box} aria-label="Pick an emoji" className="emoji-picker">
      {EMOJI.map((e) => (
        <Button appearance="plain" key={e} type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => onPick(e)} aria-label={e}>{e}</Button>
      ))}
    </div>
  );
}
