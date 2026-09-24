import { create } from 'zustand';
import type { ConversationWithMembers, Message, MessageBlock, ServerEvent } from 'shared';
import { api } from './api.ts';

export interface LiveTurn {
  turnId: string;
  conversationId: string;
  agentId: string;
  blocks: MessageBlock[]; // finalized blocks so far
  liveText: string; // streaming text not yet finalized into a block
}

interface State {
  conversations: ConversationWithMembers[];
  activeId: string | null;
  messages: Record<string, Message[]>;
  liveTurns: Record<string, LiveTurn>; // keyed by conversationId
  error: string | null;
  load: () => Promise<void>;
  select: (id: string) => Promise<void>;
  send: (text: string) => Promise<void>;
  handle: (e: ServerEvent) => void;
  resetLive: () => void;
}

export const useStore = create<State>((set, get) => ({
  conversations: [],
  activeId: null,
  messages: {},
  liveTurns: {},
  error: null,

  load: async () => {
    const conversations = await api.conversations();
    set({ conversations });
    if (!get().activeId && conversations[0]) await get().select(conversations[0].id);
  },

  select: async (id) => {
    set({ activeId: id });
    const messages = await api.messages(id);
    set((s) => ({ messages: { ...s.messages, [id]: messages } }));
  },

  send: async (text) => {
    const id = get().activeId;
    if (!id) return;
    try {
      await api.send(id, text);
      set({ error: null });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  handle: (e) => {
    set((s) => {
      switch (e.type) {
        case 'message.created': {
          const list = s.messages[e.message.conversationId] ?? [];
          if (list.some((m) => m.id === e.message.id)) return s;
          return { messages: { ...s.messages, [e.message.conversationId]: [...list, e.message] } };
        }
        case 'turn.started':
          return { liveTurns: { ...s.liveTurns, [e.conversationId]: { ...e, blocks: [], liveText: '' } } };
        case 'turn.delta': {
          const t = findTurn(s.liveTurns, e.turnId);
          if (!t) return s;
          return { liveTurns: { ...s.liveTurns, [t.conversationId]: { ...t, liveText: t.liveText + e.text } } };
        }
        case 'turn.block': {
          const t = findTurn(s.liveTurns, e.turnId);
          if (!t) return s;
          const liveText = e.block.type === 'text' ? '' : t.liveText;
          return { liveTurns: { ...s.liveTurns, [t.conversationId]: { ...t, blocks: [...t.blocks, e.block], liveText } } };
        }
        case 'turn.done': {
          const list = s.messages[e.message.conversationId] ?? [];
          const { [e.message.conversationId]: _drop, ...rest } = s.liveTurns;
          const messages = list.some((m) => m.id === e.message.id) ? list : [...list, e.message];
          return { messages: { ...s.messages, [e.message.conversationId]: messages }, liveTurns: rest };
        }
        case 'turn.error': {
          const { [e.conversationId]: _drop, ...rest } = s.liveTurns;
          return { liveTurns: rest };
        }
        default:
          return s;
      }
    });
  },

  // After a reconnect, any turn we were watching may have finished or died while we were away.
  resetLive: () => set({ liveTurns: {} }),
}));

function findTurn(turns: Record<string, LiveTurn>, turnId: string): LiveTurn | undefined {
  return Object.values(turns).find((t) => t.turnId === turnId);
}

export function connectWebSocket(): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => {
      const s = useStore.getState();
      s.resetLive();
      if (s.activeId) void s.select(s.activeId);
    };
    ws.onmessage = (ev) => useStore.getState().handle(JSON.parse(ev.data) as ServerEvent);
    ws.onclose = () => { if (!closed) setTimeout(open, 1000); };
  };
  open();
  return () => { closed = true; ws?.close(); };
}
