import { describe, expect, it } from 'vitest';
import type { Message } from 'shared';
import { editedByAgent, patchLines } from '../src/agentChanges.ts';

const patch = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,3 @@\n-old\n+new\n+more\n keep';
const reply = (agentId: string, files: { path: string; patch: string }[]): Message => ({
  id: `${agentId}-${files.length}`, conversationId: 'c', agentId, sender: 'agent', kind: 'chat', text: '',
  blocks: files.length ? [{ type: 'file_changes', files, truncated: false, omitted: false }] : [{ type: 'text', text: 'ok' }],
} as Message);

describe('edited files per agent', () => {
  it('counts added and removed lines, not the diff header', () => {
    expect(patchLines(patch)).toEqual({ added: 2, removed: 1 });
  });
  it('sums the lines of every text file, and gives none when no file has a text diff', () => {
    const binary = 'diff --git a/x.bin b/x.bin\nBinary files differ';
    const out = editedByAgent([reply('a', [{ path: 'src/a.ts', patch }, { path: 'notes.md', patch }]), reply('b', [{ path: 'x.bin', patch: binary }])]);
    expect(out.get('a')).toEqual({ files: 2, lines: { added: 4, removed: 2 } });
    expect(out.get('b')).toEqual({ files: 1, lines: null });
  });
  it('adds up an agent’s replies since the user’s last message, and counts a file edited twice once', () => {
    const user = { id: 'u', conversationId: 'c', sender: 'user', kind: 'chat', text: 'go', blocks: [] } as unknown as Message;
    const out = editedByAgent([
      reply('a', [{ path: 'old.ts', patch }]), user,
      reply('a', [{ path: 'src/a.ts', patch }]), { ...reply('a', [{ path: 'src/a.ts', patch }, { path: 'b.ts', patch }]), id: 'again' },
    ]);
    expect(out.get('a')).toEqual({ files: 2, lines: { added: 6, removed: 3 } });
  });
  it('has no entry for an agent that edited nothing since the user’s last message', () => {
    expect(editedByAgent([reply('a', [{ path: 'src/a.ts', patch }]), reply('a', [])]).get('a')).toMatchObject({ files: 1 });
    const user = { id: 'u', conversationId: 'c', sender: 'user', kind: 'chat', text: 'go', blocks: [] } as unknown as Message;
    expect(editedByAgent([reply('a', [{ path: 'src/a.ts', patch }]), user, reply('a', [])]).has('a')).toBe(false);
  });
});
