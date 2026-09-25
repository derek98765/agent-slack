import { describe, expect, it } from 'vitest';
import type { ServerEvent } from 'shared';
import { ActivityStore } from '../src/activity.ts';
import { openDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const db = openDb(':memory:');
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const agent = db.createAgent({ name: 'Bot' });
  const dm = db.createConversation({ kind: 'direct', title: 'Bot' });
  db.addMember(dm.id, agent.id);
  const activity = new ActivityStore(db, bus, () => 'Derek');
  const say = (sender: 'agent' | 'user', text: string) => {
    const message = db.insertMessage({ conversationId: dm.id, sender, agentId: sender === 'agent' ? agent.id : null, text });
    if (sender === 'agent') bus.emit({ type: 'turn.done', turnId: 't', message });
    return message;
  };
  return { db, events, dm, activity, say };
}

describe('mark unread', () => {
  it('moves the read position back to the latest reply', () => {
    const { dm, activity, say, events } = setup();
    say('user', 'hi'); say('agent', 'one'); say('agent', 'two'); say('user', 'thanks');
    activity.markConversationRead(dm.id);
    expect(activity.unreadCounts()[dm.id]).toBeUndefined();
    expect(activity.markConversationUnread(dm.id)).toBe(1);
    expect(activity.unreadCounts()[dm.id]).toBe(1);
    expect(events.at(-1)).toMatchObject({ type: 'conversation.unread', conversationId: dm.id, unread: 1 });
  });

  it('marks unread from a given message on', () => {
    const { dm, activity, say } = setup();
    const first = say('agent', 'one'); say('agent', 'two'); say('user', 'ok'); say('agent', 'three');
    activity.markConversationRead(dm.id);
    expect(activity.markConversationUnread(dm.id, first.id)).toBe(3);
  });

  it('does nothing when there is no reply to mark', () => {
    const { dm, activity, say, events } = setup();
    say('user', 'hello?');
    const before = events.length;
    expect(activity.markConversationUnread(dm.id)).toBe(0);
    expect(events.length).toBe(before);
  });

  it('marks activity items unread again', async () => {
    const { activity, say, events } = setup();
    say('agent', 'reply');
    await tick();
    const [item] = activity.list();
    activity.markRead([item.id]);
    expect(activity.markUnread([item.id, 'nope'])).toEqual([item.id]);
    expect(activity.get(item.id)?.read).toBe(false);
    expect(events.at(-1)).toEqual({ type: 'activity.unread', ids: [item.id] });
    expect(activity.markUnread([item.id])).toEqual([]);
  });
});
