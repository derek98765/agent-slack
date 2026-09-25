import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';

describe('stage 21: turns', () => {
  it('a setup failure before the turn runs never leaves the conversation busy', () => {
    const db = openDb(':memory:');
    const dataDir = mkdtempSync(join(tmpdir(), 'd-'));
    writeFileSync(join(dataDir, 'agents'), 'a file where the agents folder should be');
    const turns = new TurnCoordinator({ db, bus: new EventBus(), dataDir, run: async () => { throw new Error('not reached'); } });
    const a = db.createAgent({ name: 'A' });
    const c = db.createConversation({ kind: 'direct', title: 'A' });
    expect(() => turns.startTurn(c.id, a.id, 'hi')).toThrow();
    expect(turns.isBusy(c.id)).toBe(false);
  });
});

describe('stage 21: search', () => {
  it('matches every word in any order, not an exact phrase', () => {
    const db = openDb(':memory:');
    const c = db.createConversation({ kind: 'direct', title: 'x' });
    db.insertMessage({ conversationId: c.id, sender: 'user', text: 'the quick brown fox' });
    db.insertMessage({ conversationId: c.id, sender: 'user', text: 'a brown dog' });
    expect(db.searchMessages('fox brown').map((m) => m.text)).toEqual(['the quick brown fox']);
    expect(db.searchMessages('brown').length).toBe(2);
    expect(db.searchMessages('  " * ')).toEqual([]);
  });
});

import { parseAgentFile } from '../src/agents.ts';

describe('stage 21: hand-edited AGENT.md', () => {
  it('reads a list or map as blank and cuts an over-long language or tone', () => {
    const a = parseAgentFile('x', `---\nname: X\navatar: [1, 2]\nlanguage: ${'L'.repeat(100)}\ntone: ${'t'.repeat(400)}\n---\nhi`);
    expect(a.avatar).toBe('');
    expect(a.language).toHaveLength(60);
    expect(a.tone).toHaveLength(300);
  });
});
