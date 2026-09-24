import type { Message, MessageBlock, Sender } from 'shared';
import type { LiveTurn } from './store.ts';

export interface GroupItem { id: string; blocks: MessageBlock[]; createdAt: string; costUsd: number | null; liveText?: string }
export interface MessageGroup { key: string; sender: Sender; agentId: string | null; items: GroupItem[] }

const FIVE_MIN = 5 * 60 * 1000;

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** Slack-style grouping: consecutive messages from one sender within 5 minutes share one avatar/name header. */
export function groupMessages(messages: Message[], live?: LiveTurn): MessageGroup[] {
  const groups: MessageGroup[] = [];
  for (const msg of messages) {
    const last = groups.at(-1);
    const item: GroupItem = { id: msg.id, blocks: msg.blocks, createdAt: msg.createdAt, costUsd: msg.costUsd };
    const close = last && last.sender !== 'system' && msg.sender !== 'system' && last.sender === msg.sender && last.agentId === msg.agentId
      && Date.parse(msg.createdAt) - Date.parse(last.items.at(-1)!.createdAt) < FIVE_MIN;
    if (close) last.items.push(item);
    else groups.push({ key: msg.id, sender: msg.sender, agentId: msg.agentId, items: [item] });
  }
  if (live) {
    const item: GroupItem = { id: `live:${live.turnId}`, blocks: live.blocks, createdAt: new Date().toISOString(), costUsd: null, liveText: live.liveText };
    const last = groups.at(-1);
    if (last && last.sender === 'agent' && last.agentId === live.agentId) last.items.push(item);
    else groups.push({ key: `live:${live.turnId}`, sender: 'agent', agentId: live.agentId, items: [item] });
  }
  return groups;
}
