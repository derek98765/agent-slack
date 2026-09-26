import { describe, expect, it } from 'vitest';
import type { ServerEvent } from 'shared';
import { ActivityStore } from '../src/activity.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));

async function setup() {
  const db = (await openTestDb());
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const agent = db.createAgent({ name: 'Bot' });
  const dm = (await db.createConversation({ kind: 'direct', title: 'Bot' }));
  (await db.addMember(dm.id, agent.id));
  const activity = new ActivityStore(db, bus, () => 'Derek');
  const say = async (sender: 'agent' | 'user', text: string) => {
    const message = (await db.insertMessage({ conversationId: dm.id, sender, agentId: sender === 'agent' ? agent.id : null, text }));
    if (sender === 'agent') bus.emit({ type: 'turn.done', turnId: 't', message });
    return message;
  };
  return { db, events, dm, activity, say };
}

describe('mark unread', () => {
  it('moves the read position back to the latest reply', async () => {
    const { dm, activity, say, events } = (await setup());
    await say('user', 'hi'); await say('agent', 'one'); await say('agent', 'two'); await say('user', 'thanks');
    (await activity.markConversationRead(dm.id));
    expect((await activity.unreadCounts())[dm.id]).toBeUndefined();
    expect((await activity.markConversationUnread(dm.id))).toBe(1);
    expect((await activity.unreadCounts())[dm.id]).toBe(1);
    expect(events.at(-1)).toMatchObject({ type: 'conversation.unread', conversationId: dm.id, unread: 1 });
  });

  it('marks unread from a given message on', async () => {
    const { dm, activity, say } = (await setup());
    const first = await say('agent', 'one'); await say('agent', 'two'); await say('user', 'ok'); await say('agent', 'three');
    (await activity.markConversationRead(dm.id));
    expect((await activity.markConversationUnread(dm.id, first.id))).toBe(3);
  });

  it('does nothing when there is no reply to mark', async () => {
    const { dm, activity, say, events } = (await setup());
    await say('user', 'hello?');
    const before = events.length;
    expect((await activity.markConversationUnread(dm.id))).toBe(0);
    expect(events.length).toBe(before);
  });

  it('marks activity items unread again', async () => {
    const { activity, say, events } = (await setup());
    await say('agent', 'reply');
    await tick();
    const [item] = (await activity.list());
    (await activity.markRead([item.id]));
    expect((await activity.markUnread([item.id, 'nope']))).toEqual([item.id]);
    expect((await activity.get(item.id))?.read).toBe(false);
    expect(events.at(-1)).toEqual({ type: 'activity.unread', ids: [item.id] });
    expect((await activity.markUnread([item.id]))).toEqual([]);
  });
});
