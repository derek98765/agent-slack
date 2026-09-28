import { useEffect, useState } from 'react';
import { ASSISTANT_ID, ENGINES, type Agent, type ConversationMode } from 'shared';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import { AgentAvatar, avatarText } from './Avatar.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import ModeSwitch, { MODE_HINTS } from './ModeSwitch.tsx';
import { Skeleton, SkelAvatarRow } from './Skeleton.tsx';
import Select from './Select.tsx';

const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'channel';

export default function NewChannelModal() {
  const { closePanel, createChannel, workspaces, selectedWorkspaceId } = useStore();
  const ws = workspaces.find((w) => w.id === selectedWorkspaceId);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [ready, setReady] = useState(false);
  const [title, setTitle] = useState('');
  const [branch, setBranch] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [orchestrator, setOrchestrator] = useState<string>('pm');
  const [mode, setMode] = useState<ConversationMode>('work');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The PM is ticked by default so it can be the orchestrator; untick it for a channel without one.
  useEffect(() => {
    // The Assistant isn't a channel member: it posts for you instead.
    api.agents().then((all) => { const list = all.filter((a) => a.id !== ASSISTANT_ID); setAgents(list); setReady(true); if (list.some((a) => a.id === 'pm')) setPicked((p) => new Set([...p, 'pm'])); }).catch((e) => { setReady(true); setError(String(e)); });
  }, []);

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const orchestratorId = picked.has(orchestrator) ? orchestrator : null;
  const ok = title.trim().length > 0 && picked.size >= 2;
  const submit = async () => {
    setSaving(true); setError(null);
    try { await createChannel(title.trim(), [...picked], orchestratorId, branch.trim() || null, mode); closePanel(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <Modal label="Create a channel" onClose={closePanel} busy={saving} className="w-[520px]">
        <ModalHead title="Create a channel" onClose={closePanel} />
        <div className="modal-body px-5 pb-5 space-y-4">
          {ws && (
            <div className="flex items-center gap-2 text-ui text-ink-muted">
              <WorkspaceAvatar ws={ws} size={18} /> in <b className="text-ink">{ws.name}</b> <span className="truncate font-mono text-xs">{ws.path ?? 'folder not set on this laptop'}</span>
            </div>
          )}
          <label className="block text-ui font-black">Name
            <div className="flex items-center gap-1 mt-1"><span className="text-ink-muted">#</span>
              <input className="field" placeholder="e.g. launch" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Channel name" autoFocus /></div>
          </label>
          <div>
            <div className="text-ui font-black mb-1">Agents (pick at least 2)</div>
            <ul className="space-y-1 max-h-64 overflow-y-auto">
              {agents.map((a) => (
                <li key={a.id}>
                  <label className="flex items-center gap-2 py-1 cursor-pointer">
                    <input type="checkbox" checked={picked.has(a.id)} onChange={() => toggle(a.id)} />
                    <AgentAvatar agent={a} size={24} /><span className="font-bold whitespace-nowrap">{a.name}</span>
                    <span className="text-xs truncate text-ink-muted">{a.description || a.persona.split('\n')[0]}</span>
                  </label>
                </li>
              ))}
              {!ready && [0, 1, 2, 3].map((i) => <li key={i} aria-hidden className="py-1 flex items-center gap-2"><Skeleton w={13} h={13} /><SkelAvatarRow size={24} lines={0} seed={i} /></li>)}
              {ready && agents.length < 2 && <li className="text-ui text-ink-muted">You need at least two agents first.</li>}
            </ul>
          </div>
          {ws?.isGit && (
            <label className="block text-ui font-black">Branch
              <input className="field mt-1 font-mono text-ui" placeholder={`chat/${slug(title)} (created when the first agent replies)`} value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch" spellCheck={false} />
              <span className="block text-xs font-normal mt-1 text-ink-muted">
                Every agent in this channel works in one worktree on this branch, never on {ws.branch === 'main' || ws.branch === 'master' ? ws.branch : 'main'}. Blank means a branch named after the channel.
              </span>
            </label>
          )}
          <label className="block text-ui font-black">Orchestrator
            <Select aria-label="Orchestrator" className="mt-1" value={orchestratorId ?? ''} onChange={setOrchestrator} options={[
              { value: '', label: 'None (only @mentioned agents reply)' },
              // Orchestrators run on Claude: the coding CLIs and Minds can be members, not the router.
              ...agents.filter((a) => picked.has(a.id) && ENGINES[a.engine].orchestrate).map((a) => ({ value: a.id, label: `${avatarText(a)} ${a.name}`.trim() })),
            ]} />
            <span className="block text-xs font-normal mt-1 text-ink-muted">
              Messages with no @mention go to the orchestrator, which assigns them to members by their descriptions. Each such message costs it a turn before and after the work.
            </span>
          </label>
          <div>
            <div className="text-ui font-black mb-1">Mode</div>
            <ModeSwitch value={mode} onChange={setMode} />
            <span className="block text-xs mt-1 text-ink-muted">{MODE_HINTS[mode]} You can switch at any time from the channel header.</span>
          </div>
          {error && <div className="text-xs text-danger">{error}</div>}
          <div className="flex gap-2 justify-end">
            <button className="btn" onClick={closePanel}>Cancel</button>
            <button className="btn primary" disabled={!ok || saving} onClick={() => void submit()}>Create</button>
          </div>
        </div>
    </Modal>
  );
}
