import type { JSONContent } from '@tiptap/core';
import { create } from 'zustand';

interface ComposerDraft {
  content: JSONContent | null;
  images: string[];
  sending: boolean;
}

const draftKey = (id: string) => `agent-chat.composer-draft.${id}`;
export const useComposerDrafts = create<Record<string, ComposerDraft>>(() => ({}));

export function getComposerDraft(id: string): ComposerDraft {
  const current = useComposerDrafts.getState()[id];
  if (current) return current;
  let content: JSONContent | null = null;
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null') as JSONContent | null;
    if (saved?.type === 'doc' && Array.isArray(saved.content)) content = saved;
  } catch { /* A draft can still be kept in memory. */ }
  return { content, images: [], sending: false };
}

export function updateComposerDraft(id: string, update: (current: ComposerDraft) => ComposerDraft) {
  const current = getComposerDraft(id);
  const next = update(current);
  useComposerDrafts.setState({ [id]: next });
  if (current.content !== next.content) {
    try {
      if (next.content) localStorage.setItem(draftKey(id), JSON.stringify(next.content));
      else localStorage.removeItem(draftKey(id));
    } catch { /* Storage may be unavailable. The open app still has the draft. */ }
  }
}

/** Hooks the open composer registers so a message's actions and the agent menu can put text in it. Null while no composer is on screen. */
export const composer: { quote: ((text: string) => void) | null; mention: ((agentName: string) => void) | null; focus: (() => void) | null } = { quote: null, mention: null, focus: null };

/** "> " before every line, and a blank line after, ready for the reply. */
export function quoteText(text: string): string {
  return `${text.trim().split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')}\n`;
}
