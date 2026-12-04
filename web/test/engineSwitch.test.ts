import { describe, expect, it } from 'vitest';
import type { EngineSwitch } from 'shared';
import { chatNames, switchQuestion, switchStatus } from '../src/engineSwitch.ts';

const dm = { id: 'd', title: 'Builder', kind: 'direct' as const };
const launch = { id: 'l', title: 'launch', kind: 'group' as const };
const docs = { id: 'o', title: 'docs', kind: 'group' as const };
const builder = { name: 'Builder', engine: 'claude' as const };
const codex = { engine: 'codex' as const };

describe('engine switch wording', () => {
  it('asks about one reply in the DM, and names the chats otherwise', () => {
    const one = switchQuestion(builder, codex, [dm]);
    expect(one.title).toBe('Builder is still replying');
    expect(one.body).toMatch(/^Switching now stops this reply\. Claude will write a short summary so Codex can continue\.\n\n/);
    expect(one.choices.map((c) => [c.value, c.label])).toEqual([['done', 'Switch when done'], ['now', 'Switch now']]);
    expect(switchQuestion(builder, codex, [launch]).body).toMatch(/^It is replying in #launch\. Switching now stops this reply\./);
    expect(switchQuestion(builder, codex, [launch, dm, docs]).body)
      .toMatch(/^It is replying in its direct chat, #launch and #docs\. Switching now stops these replies\. Claude will write a short summary for each chat so Codex can continue\./);
    expect(chatNames([])).toBe('');
  });

  it('promises no summary from a Mind', () => {
    expect(switchQuestion({ name: 'Sage', engine: 'minds' }, { engine: 'claude' }, [dm]).body).toMatch(/Claude starts from the chat history\./);
    expect(switchQuestion({ name: 'Sage', engine: 'minds' }, { engine: 'minds' }, [dm]).body).toMatch(/The new Mind starts from the chat history\.[\s\S]*wait for the new Mind/);
  });

  it('says what a waiting switch waits for, from where it is shown', () => {
    const at = (phase: EngineSwitch['phase']) => ({ ...builder, switching: { phase, conversationIds: ['d'], to: { engine: 'codex', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null } } as EngineSwitch });
    expect(switchStatus(at('replying'), [dm], 'd')).toMatch(/^Builder switches to Codex when this reply is done\./);
    expect(switchStatus(at('replying'), [launch], 'd')).toMatch(/^Builder switches to Codex when it finishes replying in #launch\./);
    expect(switchStatus(at('replying'), [launch, dm])).toMatch(/finishes replying in its direct chat and #launch\. New messages to it wait for Codex\.$/);
    expect(switchStatus(at('summary'), [dm], 'd')).toBe('Claude is writing a summary for Codex. New messages to Builder wait for Codex.');
  });
});
