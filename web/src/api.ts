import type { ConversationWithMembers, Message } from 'shared';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.json() as Promise<T>;
}

export const api = {
  conversations: () => fetch('/api/conversations').then((r) => json<ConversationWithMembers[]>(r)),
  messages: (id: string) => fetch(`/api/conversations/${id}/messages`).then((r) => json<Message[]>(r)),
  send: (id: string, text: string) =>
    fetch(`/api/conversations/${id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }),
    }).then((r) => json<{ message: Message; turnId: string | null }>(r)),
};
