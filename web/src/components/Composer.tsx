import { useState } from 'react';
import { useStore } from '../store.ts';

export default function Composer() {
  const [text, setText] = useState('');
  const { send, activeId, liveTurns, error } = useStore();
  const busy = activeId ? Boolean(liveTurns[activeId]) : false;
  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setText('');
    await send(t);
  };
  return (
    <div className="border-t border-neutral-200 bg-white p-3">
      {error && <div className="text-xs text-red-600 mb-1">{error}</div>}
      <div className="flex gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
          placeholder={busy ? 'Agent is replying…' : 'Message (Enter to send, Shift+Enter for newline)'}
          rows={2}
          className="flex-1 resize-none rounded-xl border border-neutral-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button onClick={() => void submit()} disabled={busy || !text.trim()} className="px-4 rounded-xl bg-blue-600 text-white disabled:opacity-40">Send</button>
      </div>
    </div>
  );
}
