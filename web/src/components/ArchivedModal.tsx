import { Button, IconButton } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import type { Task } from 'shared';
import { api } from '../api.ts';
import { deleteChannelAndTask, unarchiveItem } from '../menus.ts';
import { archivedChannels, useStore } from '../store.ts';
import { formatWhen } from '../tasks.ts';
import Icon from './Icon.tsx';
import Modal, { ModalHead } from './Modal.tsx';

/** Every project's archived channels (each with its card) and archived cards that never got a channel. Open one to
 *  read it; Unarchive brings it back to the sidebar and the board; Delete removes it for good. */
export default function ArchivedModal() {
  const { closePanel, openConversation, conversations, workspaces } = useStore();
  const channels = archivedChannels(conversations);
  const [tasks, setTasks] = useState<Task[]>([]);
  const ids = workspaces.map((w) => w.id).join(',');
  const load = () => { Promise.all(workspaces.map((w) => api.archivedTasks(w.id))).then((all) => setTasks(all.flat())).catch(() => setTasks([])); };
  useEffect(load, [ids, conversations.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const cardsOnly = tasks.filter((t) => !t.conversationId || !conversations.some((c) => c.id === t.conversationId));
  const empty = !channels.length && !cardsOnly.length;
  return (
    <Modal label="Archived" onClose={closePanel} className="w-[560px] max-h-[80vh]">
      <ModalHead title="Archived" onClose={closePanel} className="px-6 pt-6 pb-4 border-b border-line" />
      <div className="overflow-y-auto p-6">
        <p className="text-ui text-ink-muted mb-4">Archived channels are read-only and out of the sidebar; their cards are off the board. Their branches are kept.</p>
        {empty && <p className="text-ui text-ink-muted">Nothing is archived.</p>}
        <ul className="space-y-3">
          {channels.map((c) => (
            <li key={c.id} className="cleanup-row">
              <Button appearance="plain" className="min-w-0 flex-1 text-left" onClick={() => { closePanel(); void openConversation(c.id); }} data-tip={`Open #${c.title}`}>
                <div className="font-black text-sm truncate">#{c.title}</div>
                <div className="text-xs text-ink-muted">{c.taskId ? 'With its task card · ' : ''}Archived {formatWhen(c.archivedAt!)}</div>
              </Button>
              <Button compact onClick={() => void unarchiveItem({ conversationId: c.id }, `#${c.title}`)}><Icon name="archive" size={13} />Unarchive</Button>
              <IconButton data-tip="Delete" aria-label={`Delete #${c.title}`} onClick={() => void deleteChannelAndTask(c, c.taskId ? { id: c.taskId, title: c.title } : null)}><Icon name="trash" size={15} /></IconButton>
            </li>
          ))}
          {cardsOnly.map((t) => (
            <li key={t.id} className="cleanup-row">
              <div className="min-w-0 flex-1">
                <div className="font-black text-sm truncate"><Icon name="task" size={13} className="inline -mt-0.5 mr-1" />{t.title}</div>
                <div className="text-xs text-ink-muted">Card only · Archived {formatWhen(t.archivedAt!)}</div>
              </div>
              <Button compact onClick={async () => { await unarchiveItem({ taskId: t.id }, `"${t.title}"`); load(); }}><Icon name="archive" size={13} />Unarchive</Button>
              <IconButton data-tip="Delete" aria-label={`Delete ${t.title}`} onClick={async () => { await deleteChannelAndTask(undefined, t); load(); }}><Icon name="trash" size={15} /></IconButton>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
