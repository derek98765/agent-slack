import { useEffect, useState } from 'react';
import { sameAgentName, type Agent, type AgentTemplate, type ConversationMode, type EnginesInfo, type TeamPack } from 'shared';
import { api } from '../api.ts';
import { blurb } from '../agentsPage.ts';
import { useStore } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import ModeSwitch, { MODE_HINTS } from './ModeSwitch.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

/** "Use team": who it makes (or reuses, matched by name), and the channel it opens with the PM. */
export default function TeamModal() {
  const panel = useStore((s) => s.panel);
  const { closePanel, refresh, workspaces, selectedWorkspaceId, openPanel, openConversation } = useStore();
  const packId = panel?.kind === 'team' ? panel.packId : '';
  const [data, setData] = useState<{ pack: TeamPack; templates: AgentTemplate[] } | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [engines, setEngines] = useState<EnginesInfo | null>(null);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<ConversationMode>('work');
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closePanel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [closePanel]);

  const pm = agents.find((a) => a.id === 'pm');
  const members = (data?.pack.templateIds ?? []).map((id) => data!.templates.find((t) => t.id === id)).filter((t): t is AgentTemplate => !!t)
    .map((t) => ({ t, have: agents.find((a) => sameAgentName(a.name, t.name)) }));
  const fresh = members.filter((m) => !m.have).length;
  const noCodex = engines?.codex.available === false;

  const submit = async () => {
    if (!ws || !data) return;
    setSaving(true); setError(null);
    try {
      const { conversation } = await api.createPack(data.pack.id, { title: name.trim(), workspaceId: ws.id, branch: null, mode });
      closePanel();
      await refresh().catch(() => {});
      await openConversation(conversation.id).catch(() => {});
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-30">
      <div className="modal-box w-[560px]" role="dialog" aria-modal="true" aria-label={data?.pack.name ?? 'Team'}>
        <header className="flex items-start gap-3 px-6 pt-5 pb-3 shrink-0">
          {data && <span className="tpl-face">{data.pack.avatar}</span>}
          <div className="min-w-0 flex-1">
            <h2 className="font-black text-[22px] truncate">{data?.pack.name ?? 'Team'}</h2>
            {data && <p className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>{data.pack.description}. Every agent also gets its own DM, and you can edit each one afterwards.</p>}
          </div>
          <button className="icon-btn shrink-0" onClick={closePanel} aria-label="Close" title="Close"><Icon name="x" size={16} /></button>
        </header>
        <div className="modal-body px-6 pb-3 space-y-4">
          {!data && !error && <div className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>Loading…</div>}
          {data && (
            <ul className="pack-list">
              {pm && (
                <li><AgentAvatar agent={pm} size={26} /><b>{pm.name}</b><span className="pack-tag">orchestrator</span>
                  <span className="pack-desc">Assigns your messages to the team</span></li>
              )}
              {members.map(({ t, have }) => (
                <li key={t.id}>
                  {have ? <AgentAvatar agent={have} size={26} /> : <span className="tpl-face small">{t.avatar}</span>}
                  <b>{have?.name ?? t.name}</b>
                  {have ? <span className="pack-tag">already have</span> : <span className="pack-tag new">new</span>}
                  {!have && t.engine === 'codex' && noCodex && <span className="pack-tag">on Claude (no Codex)</span>}
                  <span className="pack-desc">{blurb(have?.description || t.description)}</span>
                </li>
              ))}
            </ul>
          )}
          {data && (ws ? (
            <>
              <div className="flex items-center gap-2 text-[14px]" style={{ color: 'var(--ink-muted)' }}>
                <WorkspaceAvatar ws={ws} size={18} /> in <b style={{ color: 'var(--ink)' }}>{ws.name}</b> <span className="truncate font-mono text-[13px]">{ws.path ?? 'folder not set on this laptop'}</span>
              </div>
              <label className="block text-[14px] font-black">Channel name
                <div className="flex items-center gap-1 mt-1"><span style={{ color: 'var(--ink-muted)' }}>#</span>
                  <input className="field" value={name} onChange={(e) => setName(e.target.value)} aria-label="Channel name" autoFocus /></div>
              </label>
              <div>
                <div className="text-[14px] font-black mb-1">Mode</div>
                <ModeSwitch value={mode} onChange={setMode} />
                <span className="block text-[13px] mt-1" style={{ color: 'var(--ink-muted)' }}>{MODE_HINTS[mode]}</span>
              </div>
            </>
          ) : (
            <p className="text-[14px]">The team's channel belongs to a workspace.{' '}
              <button className="link-btn" onClick={() => openPanel({ kind: 'addWorkspace' })}>Add a workspace</button> first.</p>
          ))}
        </div>
        <div className="px-6 pb-5 pt-3 space-y-3 shrink-0" style={{ borderTop: '1px solid var(--line)' }}>
          {error && <div className="text-[14px]" role="alert" style={{ color: '#E01E5A' }}>{error}</div>}
          <div className="flex gap-2 justify-end">
            <button className="btn" onClick={closePanel}>Cancel</button>
            <button className="btn primary" disabled={!data || !ws || !name.trim() || saving} onClick={() => void submit()}>
              {saving ? 'Creating…' : fresh ? `Create ${fresh} agent${fresh === 1 ? '' : 's'} and #${name.trim() || 'channel'}` : `Create #${name.trim() || 'channel'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
