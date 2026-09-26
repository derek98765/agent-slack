import { useEffect, useState } from 'react';
import { nextFreeName, sameAgentName, TEMPLATE_GROUPS, type Agent, type AgentTemplate, type ConversationMode, type EnginesInfo, type TeamPack } from 'shared';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import AgentForm from './AgentForm.tsx';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import ModeSwitch, { MODE_HINTS } from './ModeSwitch.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

type Step = { kind: 'pick' } | { kind: 'form'; template?: AgentTemplate } | { kind: 'pack'; pack: TeamPack };

/** "Frontend: builds UI…" routes well for the PM; the card shows the part after the label. */
const blurb = (d: string) => { const s = d.replace(/^[^:]{1,24}:\s*/, ''); return s.charAt(0).toUpperCase() + s.slice(1); };

/** New agent: pick a template or a team (or Blank), then the form filled in from it. */
export default function NewAgentModal() {
  const closePanel = useStore((s) => s.closePanel);
  const [step, setStep] = useState<Step>({ kind: 'pick' });
  const [data, setData] = useState<{ templates: AgentTemplate[]; packs: TeamPack[] } | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [engines, setEngines] = useState<EnginesInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.templates().then(setData).catch((e) => { setData({ templates: [], packs: [] }); setError(e instanceof Error ? e.message : String(e)); });
    api.agents().then(setAgents).catch(() => {});
    api.engines().then(setEngines).catch(() => {});
  }, []);

  const noCodex = engines?.codex.available === false;
  // A name already in use gets a number, so the form opens ready to create.
  const pickTemplate = (t: AgentTemplate) => setStep({ kind: 'form', template: { ...t, name: nextFreeName(t.name, agents.map((a) => a.name)) } });
  const back = () => setStep({ kind: 'pick' });
  const title = step.kind === 'pack' ? step.pack.name : 'New agent';

  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-30">
      <div className={`relative bg-white rounded-xl shadow-2xl ${step.kind === 'form' ? 'w-[560px]' : 'w-[760px]'} max-w-[calc(100vw-32px)] max-h-[90vh] overflow-y-auto p-5 space-y-4`}>
        <div>
          {step.kind !== 'pick' && (
            <button className="text-[14px] font-bold mb-1" style={{ color: 'var(--accent)' }} onClick={back}>← Templates</button>
          )}
          <h2 className="font-black text-[23px] pr-8">{title}</h2>
        </div>

        {step.kind === 'pick' && (
          <>
            {error && <div className="text-[14px]" role="alert" style={{ color: '#E01E5A' }}>{error}</div>}
            {!data && <div className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>Loading templates…</div>}
            {data && data.packs.length > 0 && (
              <section>
                <h3 className="tpl-heading">Teams <span>make several agents and a channel in one go</span></h3>
                <div className="tpl-grid">
                  {data.packs.map((p) => {
                    const members = p.templateIds.map((id) => data.templates.find((t) => t.id === id)).filter((t): t is AgentTemplate => !!t);
                    return (
                      <button key={p.id} className="tpl-card" onClick={() => setStep({ kind: 'pack', pack: p })}>
                        <span className="tpl-face">{p.avatar}</span>
                        <span className="min-w-0">
                          <span className="tpl-name">{p.name}</span>
                          <span className="tpl-desc">{p.description}</span>
                          <span className="tpl-members" aria-label={members.map((m) => m.name).join(', ')}>{members.map((m) => m.avatar).join(' ')} + PM</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            {data && (
              <section>
                <h3 className="tpl-heading">Agents</h3>
                {[...TEMPLATE_GROUPS, 'Yours'].map((group, i) => {
                  const list = data.templates.filter((t) => t.group === group);
                  if (!list.length && i > 0) return null;
                  return (
                    <div key={group}>
                      <h4 className="tpl-sub">{group}</h4>
                      <div className="tpl-grid">
                        {i === 0 && (
                          <button className="tpl-card" onClick={() => setStep({ kind: 'form' })}>
                            <span className="tpl-face tpl-blank">+</span>
                            <span className="min-w-0"><span className="tpl-name">Blank</span><span className="tpl-desc">Start from an empty form</span></span>
                          </button>
                        )}
                        {list.map((t) => (
                          <button key={t.id} className="tpl-card" onClick={() => pickTemplate(t)}>
                            <span className="tpl-face">{t.avatar || t.name.charAt(0).toUpperCase()}</span>
                            <span className="min-w-0">
                              <span className="tpl-name">{t.name}</span>
                              <span className="tpl-desc">{blurb(t.description) || t.persona.split('\n')[0]}</span>
                              <span className="tpl-tags">
                                {t.engine === 'codex'
                                  ? <span title={noCodex ? 'Codex is not available here: this starts on Claude' : undefined}>{noCodex ? 'Codex (not available)' : 'Codex'}</span>
                                  : t.model && <span>{t.model}</span>}
                                {t.disallowedTools.includes('Edit') && <span>read-only</span>}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </section>
            )}
            <p className="hint">Your own templates live in <code>data/templates/&lt;name&gt;/AGENT.md</code>. Right-click an agent and pick “Save as template” to add one.</p>
          </>
        )}

        {step.kind === 'form' && <AgentForm key={step.template?.id ?? 'blank'} template={step.template} onCancel={closePanel} />}
        {step.kind === 'pack' && data && <PackForm pack={step.pack} templates={data.templates} agents={agents} noCodex={noCodex} />}

        <button className="icon-btn absolute !mt-0 top-3 right-3" onClick={closePanel} aria-label="Close" title="Close"><Icon name="x" size={16} /></button>
      </div>
    </div>
  );
}

/** A team pack: who it makes (or reuses), and the channel it opens. */
function PackForm({ pack, templates, agents, noCodex }: { pack: TeamPack; templates: AgentTemplate[]; agents: Agent[]; noCodex: boolean }) {
  const { closePanel, refresh, select, workspaces, selectedWorkspaceId } = useStore();
  const ws = workspaces.find((w) => w.id === selectedWorkspaceId);
  const [name, setName] = useState(pack.channel);
  const [mode, setMode] = useState<ConversationMode>('work');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pm = agents.find((a) => a.id === 'pm');
  const members = pack.templateIds.map((id) => templates.find((t) => t.id === id)).filter((t): t is AgentTemplate => !!t)
    .map((t) => ({ t, have: agents.find((a) => sameAgentName(a.name, t.name)) }));
  const fresh = members.filter((m) => !m.have).length;

  const submit = async () => {
    if (!ws) { setError('Add a workspace first: channels belong to one.'); return; }
    setSaving(true); setError(null);
    try {
      const { conversation } = await api.createPack(pack.id, { title: name.trim(), workspaceId: ws.id, branch: null, mode });
      closePanel();
      await refresh().catch(() => {});
      await select(conversation.id).catch(() => {});
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-4">
      <p className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>{pack.description}. Every agent also gets its own DM, and you can edit each one afterwards.</p>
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
      {ws && (
        <div className="flex items-center gap-2 text-[14px]" style={{ color: 'var(--ink-muted)' }}>
          <WorkspaceAvatar ws={ws} size={18} /> in <b style={{ color: 'var(--ink)' }}>{ws.name}</b> <span className="truncate font-mono text-[13px]">{ws.path ?? 'folder not set on this laptop'}</span>
        </div>
      )}
      <label className="block text-[14px] font-black">Channel name
        <div className="flex items-center gap-1 mt-1"><span style={{ color: 'var(--ink-muted)' }}>#</span>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} aria-label="Channel name" autoFocus /></div>
      </label>
      <div>
        <div className="text-[14px] font-black mb-1">Mode</div>
        <ModeSwitch value={mode} onChange={setMode} />
        <span className="block text-[13px] mt-1" style={{ color: 'var(--ink-muted)' }}>{MODE_HINTS[mode]}</span>
      </div>
      {error && <div className="text-[14px]" role="alert" style={{ color: '#E01E5A' }}>{error}</div>}
      <div className="flex gap-2 justify-end">
        <button className="btn" onClick={closePanel}>Cancel</button>
        <button className="btn primary" disabled={!name.trim() || saving} onClick={() => void submit()}>
          {saving ? 'Creating…' : fresh ? `Create ${fresh} agent${fresh === 1 ? '' : 's'} and #${name.trim() || 'channel'}` : `Create #${name.trim() || 'channel'}`}
        </button>
      </div>
    </div>
  );
}
