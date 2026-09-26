import { useEffect, useRef, useState } from 'react';
import { nextFreeName, type Agent, type AgentTemplate, type EnginesInfo } from 'shared';
import { api, type ImportCandidate } from '../api.ts';
import { blurb, matchesSearch, modelLabel, useAgentsPage } from '../agentsPage.ts';
import { useStore, type NewAgentTab } from '../store.ts';
import AgentForm from './AgentForm.tsx';
import Icon from './Icon.tsx';

const TABS: { id: NewAgentTab; label: string; icon: string; title: string }[] = [
  { id: 'custom', label: 'Custom', icon: 'edit', title: 'New agent' },
  { id: 'templates', label: 'Templates', icon: 'grid', title: 'Start from a template' },
  { id: 'import', label: 'Import from ~/.claude', icon: 'download', title: 'Import from ~/.claude/agents' },
];

/** The create agent modal: side tabs for an empty form (Custom), the built-in templates, and importing Claude Code
 *  subagents. Picking a template fills the Custom form. */
export default function NewAgentModal() {
  const panel = useStore((s) => s.panel);
  const closePanel = useStore((s) => s.closePanel);
  const start = panel?.kind === 'new' ? panel : null;
  const [tab, setTab] = useState<NewAgentTab>(start?.template ? 'custom' : start?.tab ?? 'custom');
  const [template, setTemplate] = useState<AgentTemplate | undefined>(start?.template);
  // Bumped on every template pick, so the same template picked twice still resets the form.
  const [formKey, setFormKey] = useState(0);
  const typed = useRef(false);
  const [templates, setTemplates] = useState<AgentTemplate[] | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [engines, setEngines] = useState<EnginesInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.templates().then((d) => setTemplates(d.templates)).catch((e) => { setTemplates([]); setError(e instanceof Error ? e.message : String(e)); });
    api.agents().then(setAgents).catch(() => {});
    api.engines().then(setEngines).catch(() => {});
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closePanel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [closePanel]);

  const pick = (t: AgentTemplate) => {
    if (typed.current && !confirm(`Replace what you typed with the ${t.name} template?`)) return;
    // A name already in use gets a number, so the form opens ready to create.
    setTemplate({ ...t, name: nextFreeName(t.name, agents.map((a) => a.name)) });
    typed.current = false;
    setFormKey((k) => k + 1);
    setTab('custom');
  };
  const current = TABS.find((x) => x.id === tab)!;

  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-30">
      <div className="modal-box new-agent-modal" role="dialog" aria-modal="true" aria-label="New agent">
        <nav className="new-agent-tabs" aria-label="How to create">
          <div className="new-agent-tabs-title">New agent</div>
          {TABS.map((x) => (
            <button key={x.id} className="new-agent-tab" aria-current={tab === x.id ? 'page' : undefined} onClick={() => setTab(x.id)}>
              <Icon name={x.icon} size={16} /><span>{x.label}</span>
            </button>
          ))}
        </nav>
        <section className="flex-1 min-w-0 flex flex-col min-h-0">
          <header className="flex items-start gap-3 px-6 pt-5 pb-3 shrink-0">
            <div className="min-w-0 flex-1">
              <h2 className="font-black text-[22px] truncate">{tab === 'custom' && template ? template.name : current.title}</h2>
              {tab === 'custom' && template && (
                <p className="text-[13px]" style={{ color: 'var(--ink-muted)' }}>
                  From the {template.avatar} template. Everything stays editable.{' '}
                  <button className="link-btn" onClick={() => {
                    if (typed.current && !confirm('Clear the form?')) return;
                    setTemplate(undefined); typed.current = false; setFormKey((k) => k + 1);
                  }}>Start empty</button>
                </p>
              )}
            </div>
            <button className="icon-btn shrink-0" onClick={closePanel} aria-label="Close" title="Close"><Icon name="x" size={16} /></button>
          </header>
          {tab === 'custom' && (
            <div className="modal-body px-6 pb-5">
              <AgentForm key={formKey} template={template} onCancel={closePanel} onTyped={(v) => { typed.current = v; }} />
            </div>
          )}
          {tab === 'templates' && <TemplatesTab templates={templates} error={error} noCodex={engines?.codex.available === false} onPick={pick} />}
          {tab === 'import' && <ImportTab />}
        </section>
      </div>
    </div>
  );
}

/** The built-in templates as a compact list with a search box. */
function TemplatesTab({ templates, error, noCodex, onPick }: { templates: AgentTemplate[] | null; error: string | null; noCodex: boolean; onPick: (t: AgentTemplate) => void }) {
  const [query, setQuery] = useState('');
  const { closePanel, setView } = useStore();
  const shown = templates?.filter((t) => matchesSearch(t, query)) ?? [];
  const toTeams = () => { closePanel(); useAgentsPage.getState().set({ chip: 'Teams', showAll: false }); setView('agents'); };
  return (
    <>
      <div className="px-6 pb-3 shrink-0">
        <label className="search-field">
          <Icon name="search" size={15} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search templates" aria-label="Search templates" autoFocus />
        </label>
      </div>
      <div className="modal-body px-6 pb-5">
        {error && <div className="text-[14px]" role="alert" style={{ color: '#E01E5A' }}>{error}</div>}
        {!templates && <div className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>Loading templates…</div>}
        {templates && !shown.length && <div className="text-[14px] py-2" style={{ color: 'var(--ink-muted)' }}>No template matches “{query}”.</div>}
        <ul className="tpl-list">
          {shown.map((t) => (
            <li key={t.id}>
              <button className="tpl-row" onClick={() => onPick(t)}>
                <span className="tpl-face small">{t.avatar}</span>
                <span className="min-w-0 flex-1">
                  <span className="tpl-name">{t.name}</span>
                  <span className="tpl-desc one-line">{blurb(t.description)}</span>
                </span>
                <span className="tpl-model">{modelLabel(t, noCodex)}</span>
              </button>
            </li>
          ))}
        </ul>
        <button className="link-btn mt-3 text-[14px]" onClick={toTeams}>Teams are on the Agents page →</button>
      </div>
    </>
  );
}

/** Picks Claude Code subagent files from ~/.claude/agents and turns them into agents. */
function ImportTab() {
  const { closePanel, refresh, select } = useStore();
  const [candidates, setCandidates] = useState<ImportCandidate[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.importCandidates().then(setCandidates).catch((e) => { setCandidates([]); setError(e instanceof Error ? e.message : String(e)); });
  }, []);

  const toggle = (file: string) => setPicked((s) => { const n = new Set(s); if (n.has(file)) n.delete(file); else n.add(file); return n; });

  const submit = async () => {
    setError(null); setBusy(true);
    try {
      const { created, skipped } = await api.importAgents([...picked]);
      await refresh();
      if (skipped.length && !created.length) { setError(`Nothing imported; skipped: ${skipped.join(', ')}`); return; }
      if (created[0]) {
        const conv = useStore.getState().conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === created[0].id);
        if (conv) await useStore.getState().openConversation(conv.id).catch(() => select(conv.id));
      }
      closePanel();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const available = candidates?.filter((c) => !c.imported) ?? [];

  return (
    <>
      <p className="px-6 pb-3 text-[14px] shrink-0" style={{ color: 'var(--ink-muted)' }}>
        Each subagent file becomes an agent with its name, model, and system prompt as the persona. Tool allowlists and skills are not carried over.
      </p>
      <div className="modal-body px-6 pb-3 space-y-2">
        {candidates === null && <div className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>Looking for agent files…</div>}
        {candidates?.length === 0 && <div className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>No agent files found in ~/.claude/agents.</div>}
        {candidates?.map((c) => (
          <label key={c.file} className={`flex items-start gap-2 p-2 rounded ${c.imported ? 'opacity-50' : 'hover:bg-[var(--hover-row)] cursor-pointer'}`}>
            <input type="checkbox" className="mt-1" checked={c.imported || picked.has(c.file)} disabled={c.imported || busy} onChange={() => toggle(c.file)} aria-label={`Import ${c.name}`} />
            <span className="min-w-0">
              <span className="font-black text-[15px]">{c.name}</span>
              {c.model && <span className="ml-2 text-[13px]" style={{ color: 'var(--ink-muted)' }}>{c.model}</span>}
              {c.imported && <span className="ml-2 text-[13px]" style={{ color: 'var(--ink-muted)' }}>already imported</span>}
              <span className="line-clamp-2 text-[13px]" style={{ color: 'var(--ink-muted)' }}>{c.description || c.file}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="px-6 pb-5 pt-3 space-y-3 shrink-0" style={{ borderTop: '1px solid var(--line)' }}>
        {error && <div className="text-[14px]" role="alert" style={{ color: '#E01E5A' }}>{error}</div>}
        <div className="flex gap-2 justify-end">
          <button onClick={closePanel} className="btn">Cancel</button>
          <button onClick={() => void submit()} className="btn primary" disabled={busy || picked.size === 0 || available.length === 0}>
            Import {picked.size > 0 ? `${picked.size} agent${picked.size === 1 ? '' : 's'}` : ''}
          </button>
        </div>
      </div>
    </>
  );
}
