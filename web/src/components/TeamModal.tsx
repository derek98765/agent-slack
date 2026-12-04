import { useEffect, useState } from 'react';
import { adminOf, ENGINES, sameAgentName, templateEngine, type Agent, type AgentTemplate, type EnginesInfo, type TeamPack } from 'shared';
import { api } from '../api.ts';
import { blurb } from '../agentsPage.ts';
import { useStore } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import Modal from './Modal.tsx';
import { ChannelKindSwitch, KIND_HINTS } from './NewChannelModal.tsx';
import { SkelAvatarRow, SkelBox } from './Skeleton.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

/** "Use team": who it makes (or reuses, matched by name), and the channel it opens (the admin joins and orchestrates). */
export default function TeamModal() {
  const panel = useStore((s) => s.panel);
  const { closePanel, refresh, workspaces, selectedWorkspaceId, openPanel, openConversation } = useStore();
  const packId = panel?.kind === 'team' ? panel.packId : '';
  const [data, setData] = useState<{ pack: TeamPack; templates: AgentTemplate[] } | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [engines, setEngines] = useState<EnginesInfo | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'work' | 'discuss'>('work');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ws = workspaces.find((w) => w.id === selectedWorkspaceId);

  useEffect(() => {
    api.templates().then((d) => {
      const pack = d.packs.find((p) => p.id === packId);
      if (!pack) { setError('That team no longer exists.'); return; }
      setData({ pack, templates: d.templates });
      setName(pack.channel);
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    api.agents().then(setAgents).catch(() => {});
    api.engines().then(setEngines).catch(() => {});
  }, [packId]);

  const pm = adminOf(agents);
  const members = (data?.pack.templateIds ?? []).map((id) => data!.templates.find((t) => t.id === id)).filter((t): t is AgentTemplate => !!t)
    .map((t) => ({ t, have: agents.find((a) => sameAgentName(a.name, t.name)) }));
  const fresh = members.filter((m) => !m.have).length;

  const submit = async () => {
    if (!ws || !data) return;
    setSaving(true); setError(null);
    try {
      const { conversation } = await api.createPack(data.pack.id, { title: name.trim(), workspaceId: ws.id, branch: null, kind });
      closePanel();
      await refresh().catch(() => {});
      await openConversation(conversation.id).catch(() => {});
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <Modal label={data?.pack.name ?? 'Team'} onClose={closePanel} busy={saving} className="w-[560px]">
        <header className="flex items-start gap-3 px-6 pt-5 pb-3 shrink-0">
          {data && <span className="tpl-face">{data.pack.avatar}</span>}
          <div className="min-w-0 flex-1">
            <h2 className="font-black text-heading truncate">{data?.pack.name ?? 'Team'}</h2>
            {data && <p className="text-ui text-ink-muted">{data.pack.description}. Every agent also gets its own DM, and you can edit each one afterwards.</p>}
          </div>
          <button className="icon-btn shrink-0" onClick={closePanel} aria-label="Close" data-tip="Close"><Icon name="x" size={16} /></button>
        </header>
        <div className="modal-body px-6 pb-3 space-y-4">
          {!data && !error && (
            <SkelBox label="Loading…" className="pack-list">
              {[0, 1, 2, 3].map((i) => <div key={i} className="px-2.5 py-2" aria-hidden><SkelAvatarRow size={26} lines={0} seed={i} /></div>)}
            </SkelBox>
          )}
          {data && (
            <ul className="pack-list">
              {pm && (
                <li><AgentAvatar agent={pm} size={26} /><b>{pm.name}</b><span className="pill square">admin · orchestrator</span>
                  <span className="pack-desc">Joins every channel and assigns your messages to the team</span></li>
              )}
              {members.map(({ t, have }) => (
                <li key={t.id}>
                  {have ? <AgentAvatar agent={have} size={26} /> : <span className="tpl-face small">{t.avatar}</span>}
                  <b>{have?.name ?? t.name}</b>
                  {have ? <span className="pill square">already have</span> : <span className="pill square success">new</span>}
                  {!have && engines && templateEngine(t, engines).engine !== t.engine && <span className="pill square">on Claude (no {ENGINES[t.engine].short})</span>}
                  <span className="pack-desc">{blurb(have?.description || t.description)}</span>
                </li>
              ))}
            </ul>
          )}
          {data && (ws ? (
            <>
              <div className="flex items-center gap-2 text-ui text-ink-muted">
                <WorkspaceAvatar ws={ws} size={18} /> in <b className="text-ink">{ws.name}</b> <span className="truncate font-mono text-xs">{ws.path ?? 'folder not set on this laptop'}</span>
              </div>
              <label className="block text-ui font-black">Channel name
                <div className="flex items-center gap-1 mt-1"><span className="text-ink-muted">#</span>
                  <input className="field" value={name} onChange={(e) => setName(e.target.value)} aria-label="Channel name" autoFocus /></div>
              </label>
              <div>
                <div className="text-ui font-black mb-1">Kind</div>
                <ChannelKindSwitch value={kind} onChange={setKind} />
                <span className="block text-xs mt-1 text-ink-muted">{KIND_HINTS[kind]}</span>
              </div>
            </>
          ) : (
            <p className="text-ui">The team's channel belongs to a workspace.{' '}
              <button className="link-btn" onClick={() => openPanel({ kind: 'addWorkspace' })}>Create a workspace</button> first.</p>
          ))}
        </div>
        <div className="px-6 pb-5 pt-3 space-y-3 shrink-0 border-t border-line">
          {error && <div className="text-ui text-danger" role="alert">{error}</div>}
          <div className="flex gap-2 justify-end">
            <button className="btn" onClick={closePanel}>Cancel</button>
            <button className="btn primary" disabled={!data || !ws || !name.trim() || saving} onClick={() => void submit()}>
              {saving ? 'Creating…' : fresh ? `Create ${fresh} agent${fresh === 1 ? '' : 's'} and #${name.trim() || 'channel'}` : `Create #${name.trim() || 'channel'}`}
            </button>
          </div>
        </div>
    </Modal>
  );
}
