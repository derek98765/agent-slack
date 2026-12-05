import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentEngine, MessageBlock, ServerEvent } from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { beginTurnFileChanges } from '../src/fileChanges.ts';
import { TurnCoordinator } from '../src/turns.ts';

const destroys: Array<() => void> = [];
function workspace() {
  const cwd = mkdtempSync(join(tmpdir(), 'turn-files-'));
  destroys.push(() => rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}
function track(cwd: string, engine: AgentEngine) {
  const tracker = beginTurnFileChanges(cwd, engine)!;
  destroys.push(() => tracker.close());
  return tracker;
}
function report(tracker: ReturnType<typeof track>, input: unknown, name = 'Edit', isError = false, content = '') {
  tracker.accept({ type: 'tool_use', id: 'tool', name, input });
  tracker.accept({ type: 'tool_result', toolUseId: 'tool', isError, content });
}
afterEach(() => { for (const close of destroys.splice(0).reverse()) close(); });

describe('per-turn file changes', () => {
  it('uses the before and after text of only Codex-reported paths without Git', () => {
    const cwd = workspace();
    writeFileSync(join(cwd, 'edit.ts'), 'unchanged\nconst status = 0;\n');
    writeFileSync(join(cwd, 'remove.ts'), 'const unused = 1;\n');
    writeFileSync(join(cwd, 'unrelated.ts'), 'old unrelated');
    const tracker = track(cwd, 'codex');
    writeFileSync(join(cwd, 'edit.ts'), 'unchanged\nconst status = 1;\n');
    writeFileSync(join(cwd, 'unrelated.ts'), 'unrelated change');
    writeFileSync(join(cwd, 'add.ts'), 'export const added = 1;');
    rmSync(join(cwd, 'remove.ts'));
    report(tracker, { changes: [
      { path: 'edit.ts', kind: 'update' },
      { path: 'remove.ts', kind: 'delete' },
      { path: 'add.ts', kind: 'add' },
    ] });
    expect(tracker.finish()).toEqual({
      type: 'file_changes', truncated: false, omitted: false,
      files: [
        { path: 'edit.ts', patch: expect.stringContaining('-const status = 0;\n+const status = 1;') },
        { path: 'remove.ts', patch: expect.stringContaining('-const unused = 1;') },
        { path: 'add.ts', patch: expect.stringContaining('+export const added = 1;') },
      ],
    });
  });

  it('discards a Codex preview for a workspace used by two agents, including nested roots', () => {
    const cwd = workspace();
    mkdirSync(join(cwd, 'nested'));
    writeFileSync(join(cwd, 'nested', 'edit.ts'), 'old');
    const tracker = track(cwd, 'codex');
    writeFileSync(join(cwd, 'nested', 'edit.ts'), 'structured');
    report(tracker, { changes: [{ path: 'nested/edit.ts', kind: 'update' }] });
    const other = track(join(cwd, 'nested'), 'claude');
    writeFileSync(join(cwd, 'nested', 'edit.ts'), 'several authors');
    other.close();
    expect(tracker.finish()).toEqual({ type: 'file_changes', files: [], truncated: false, omitted: true });
  });

  it('takes a new baseline after an untracked command and does not attribute the command', () => {
    const cwd = workspace();
    writeFileSync(join(cwd, 'edit.ts'), 'initial');
    const tracker = track(cwd, 'codex');
    tracker.accept({ type: 'tool_use', id: 'cmd', name: 'Bash', input: { command: 'shell command' } });
    writeFileSync(join(cwd, 'edit.ts'), 'command text');
    tracker.accept({ type: 'tool_result', toolUseId: 'cmd', isError: false, content: '' });
    writeFileSync(join(cwd, 'edit.ts'), 'structured edit');
    report(tracker, { changes: [{ path: 'edit.ts', kind: 'update' }] });
    expect(tracker.finish()?.files[0].patch).toContain('-command text\n+structured edit');
  });

  it.each(['claude', 'grok', 'gemini'] as const)('uses explicit old/new snippets from successful %s edit tools', (engine) => {
    const cwd = workspace();
    const tracker = track(cwd, engine);
    report(tracker, { file_path: 'edit.ts', old_string: 'old', new_string: 'new' });
    report(tracker, { file_path: 'failed.ts', old_string: 'old', new_string: 'not written' }, 'Edit', true);
    expect(tracker.finish()?.files).toEqual([{ path: 'edit.ts', patch: '@@ Changed text @@\n-old\n+new' }]);
  });

  it('records a confirmed Claude creation and omits overwrites without the original text', () => {
    const tracker = track(workspace(), 'claude');
    report(tracker, { file_path: 'new.ts', content: 'export const count = 1;' }, 'Write', false, 'File created successfully at: new.ts');
    report(tracker, { file_path: 'overwrite.ts', content: 'unknown old value' }, 'Write', false, 'Updated overwrite.ts');
    expect(tracker.finish()).toEqual({
      type: 'file_changes', files: [{ path: 'new.ts', patch: '@@ Changed text @@\n+export const count = 1;' }],
      truncated: false, omitted: true,
    });
  });

  it('excludes secret-bearing text, private paths and symlink escapes, and marks large patches', () => {
    const cwd = workspace(), external = workspace();
    writeFileSync(join(external, 'outside.ts'), 'non-workspace content');
    symlinkSync(external, join(cwd, 'symlink'), 'dir');
    const tracker = track(cwd, 'claude');
    for (const path of ['symlink/outside.ts', '.env.ts', '../outside.ts', 'credentials.json']) {
      report(tracker, { file_path: path, old_string: 'old', new_string: 'new' });
    }
    report(tracker, { file_path: 'config.js', old_string: 'const empty = true;', new_string: 'const API_KEY = "example-value-for-test";' });
    report(tracker, { file_path: 'large.ts', old_string: 'before', new_string: 'x\n'.repeat(600) });
    expect(tracker.finish()).toEqual({ type: 'file_changes', files: [], truncated: true, omitted: true });
  });

  it('publishes the preview before completion and stores it with the final reply', async () => {
    const cwd = workspace();
    const dataDir = workspace();
    const db = await openTestDb(join(dataDir, 'agents'));
    try {
      const project = await db.createWorkspace({ name: 'Scratch', path: cwd });
      await db.setSetting('selected_workspace_id', project.id);
      const agent = db.createAgent({ name: 'Coder', engine: 'codex', sandbox: 'workspace-write' });
      const conversation = await db.createConversation({ kind: 'direct', title: agent.name, workspaceId: project.id });
      const bus = new EventBus();
      const events: ServerEvent[] = [];
      bus.subscribe((event) => events.push(event));
      const turns = new TurnCoordinator({ db, bus, dataDir, run: async (input) => {
        expect(input.cwd).toBe(cwd);
        writeFileSync(join(input.cwd, 'edit.ts'), 'after');
        const blocks: MessageBlock[] = [
          { type: 'tool_use', id: 'id1', name: 'Edit', input: { changes: [{ path: 'edit.ts', kind: 'update' }] } },
          { type: 'tool_result', toolUseId: 'id1', content: 'completed', isError: false },
          { type: 'text', text: 'Edited the file.' },
        ];
        for (const block of blocks) input.onEvent({ type: 'block', block });
        return { text: 'Edited the file.', sessionId: null, costUsd: null, error: null, blocks };
      } });
      writeFileSync(join(cwd, 'edit.ts'), 'before');
      await turns.startTurn(conversation.id, agent.id, 'Edit the file.').done;
      const preview = expect.objectContaining({
        type: 'file_changes', files: [{ path: 'edit.ts', patch: '@@ Changed text @@\n-before\n+after' }],
      });
      const messages = await db.listMessages(conversation.id);
      expect(messages.at(-1)?.blocks.filter((b) => b.type !== 'ran_in').at(-1)).toEqual(preview);
      expect(events.at(-2)).toEqual(expect.objectContaining({ type: 'turn.block', block: preview }));
      expect(events.at(-1)?.type).toBe('turn.done');
    } finally {
      await db.close();
    }
  });
});
