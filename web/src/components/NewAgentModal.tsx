import { useEffect, useRef, useState } from 'react';
import { ENGINES, engineStatus, nextFreeName, type Agent, type AgentEngine, type AgentTemplate, type EnginesInfo } from 'shared';
import { api, type ImportSource } from '../api.ts';
import { blurb, matchesSearch, modelLabel, useAgentsPage } from '../agentsPage.ts';
import { copyText } from '../menu.tsx';
import { placeholderColor } from './Avatar.tsx';
import { useStore, type NewAgentTab } from '../store.ts';
import AgentForm from './AgentForm.tsx';
import ProviderLogo from './ProviderLogo.tsx';
import Icon from './Icon.tsx';
import Modal from './Modal.tsx';

const TABS: { id: NewAgentTab; label: string; icon: string; title: string }[] = [
  { id: 'custom', label: 'Custom', icon: 'edit', title: 'New agent' },
  { id: 'templates', label: 'Templates', icon: 'grid', title: 'Start from a template' },
  { id: 'import', label: 'Import', icon: 'download', title: 'Import agents' },
];

/** The create agent modal: side tabs for an empty form (Custom), the built-in templates, and importing agents from
 *  Claude Code, Codex or Minds. Picking a template fills the Custom form. */
export default function NewAgentModal() {
  const panel = useStore((s) => s.panel);
  const closePanel = useStore((s) => s.closePanel);
  const start = panel?.kind === 'new' ? panel : null;
  // Opened from a template card on the Agents page: just the form, no side tabs.
  const [bare] = useState(!!start?.template);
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
  // Esc and a click outside ask first when the form has something typed in it.
  const dismiss = () => { if (typed.current && !confirm('Discard this new agent?')) return; closePanel(); };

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
    <Modal label="New agent" onClose={dismiss} className={`new-agent-modal${bare ? ' bare' : ''}${tab === 'import' ? ' wide' : ''}`}>
        {!bare && <nav className="new-agent-tabs" aria-label="How to create">
          <div className="new-agent-tabs-title">New agent</div>
          {TABS.map((x) => (
            <button key={x.id} className="new-agent-tab" aria-current={tab === x.id ? 'page' : undefined} onClick={() => setTab(x.id)}>
              <Icon name={x.icon} size={16} /><span>{x.label}</span>
            </button>
          ))}
        </nav>}
        <section className="flex-1 min-w-0 flex flex-col min-h-0">
          <header className="flex items-start gap-3 px-6 pt-5 pb-3 shrink-0">
            <div className="min-w-0 flex-1">
              <h2 className="font-black text-heading truncate">{tab === 'custom' && template ? template.name : current.title}</h2>
              {tab === 'custom' && template && (
                <p className="text-xs text-ink-muted">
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
            <div className="modal-body px-6">
              <AgentForm key={formKey} template={template} onCancel={closePanel} onTyped={(v) => { typed.current = v; }} />
            </div>
          )}
          {tab === 'templates' && <TemplatesTab templates={templates} error={error} engines={engines} onPick={pick} />}
          {tab === 'import' && <ImportTab engines={engines} />}
        </section>
    </Modal>
  );
}

/** The built-in templates as a grid of cards, with a search box. */
function TemplatesTab({ templates, error, engines, onPick }: { templates: AgentTemplate[] | null; error: string | null; engines: EnginesInfo | null; onPick: (t: AgentTemplate) => void }) {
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
        {error && <div className="text-ui text-danger" role="alert">{error}</div>}
        {!templates && <div className="text-ui text-ink-muted">Loading templates…</div>}
        {templates && !shown.length && <div className="text-ui py-2 text-ink-muted">No template matches “{query}”.</div>}
        <div className="tpl-grid-sm">
          {shown.map((t) => (
            <button key={t.id} className="card pickable tpl-small" onClick={() => onPick(t)}>
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="tpl-face small">{t.avatar}</span>
                <span className="tpl-name truncate">{t.name}</span>
              </span>
              <span className="tpl-desc">{blurb(t.description)}</span>
              <span className="flex gap-1.5 mt-auto pt-1">
                <span className="pill square">{modelLabel(t, engines)}</span>
                {t.disallowedTools.includes('Edit') && <span className="pill square">read-only</span>}
              </span>
            </button>
          ))}
        </div>
        <button className="link-btn mt-4 text-ui" onClick={toTeams}>Teams are on the Agents page →</button>
      </div>
    </>
  );
}

type Source = ImportSource | 'minds';
const SOURCES: { id: Source; name: string; hint: string }[] = [
  { id: 'claude', name: 'Claude Code', hint: 'Your subagents' },
  { id: 'codex', name: 'Codex', hint: 'Your custom agents' },
  { id: 'gemini', name: 'Gemini', hint: 'Your agents' },
  { id: 'grok', name: 'Grok', hint: 'Your agents' },
  { id: 'minds', name: 'Minds', hint: 'Your Minds' },
];

/** One card in the import list, whatever the source. For a Mind, `key` is its mind id. */
interface Item { key: string; name: string; description: string; meta: string | null; imported: boolean; mind?: boolean }

/** Imports agents from Claude Code (~/.claude/agents), Codex (~/.codex/agents), the Gemini and Grok CLIs
 *  (~/.gemini/agents, ~/.grok/agents) or HelloMinds. Minds can only be added this way. */
function ImportTab({ engines }: { engines: EnginesInfo | null }) {
  const { closePanel, refresh, openConversation } = useStore();
  const [source, setSource] = useState<Source>('claude');
  const [items, setItems] = useState<Item[] | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  // Minds' cognition balances arrive after the list (one CLI call per Mind); null = not in yet.
  const [cognition, setCognition] = useState<Record<string, number | null> | null>(null);

  useEffect(() => {
    let live = true;
    setItems(null); setPicked(new Set()); setError(null); setUnavailable(null); setQuery(''); setCognition(null);
    const fail = (e: unknown) => { if (!live) return; setItems([]); setError(e instanceof Error ? e.message : String(e)); };
    if (source === 'minds') {
      api.importableMinds().then((r) => {
        if (!live) return;
        if (!r.available) setUnavailable(`Minds is not available here: ${r.reason ?? 'the minds CLI was not found'}.`);
        // Not-yet-added first, then by name, so two Minds with one name sit together and their ids tell them apart.
        const list = r.minds.map((m) => ({ key: m.mindId, name: m.name, description: '', meta: m.model, imported: m.imported, mind: true }))
          .sort((a, b) => Number(a.imported) - Number(b.imported) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.key.localeCompare(b.key));
        setItems(list);
        if (r.available && list.length) api.mindCognitions().then((c) => live && setCognition(c)).catch(() => live && setCognition({}));
      }).catch(fail);
    } else {
      api.importCandidates(source).then((list) => live && setItems(list.map((c) => ({ key: c.file, name: c.name, description: c.description || c.file, meta: c.model, imported: c.imported })))).catch(fail);
    }
    return () => { live = false; };
  }, [source]);
  const cliMissing = source !== 'claude' && source !== 'minds' && !!engines && !engineStatus(engines, source).available;
  const blocked = unavailable ?? (cliMissing ? `${ENGINES[source as AgentEngine].short} is not available here: ${engineStatus(engines, source as AgentEngine).reason ?? 'not installed'}.` : null);

  const toggle = (key: string) => setPicked((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const shown = (items ?? []).filter((c) => matchesSearch({ name: c.name, description: `${c.description} ${c.mind ? c.key : ''}` }, query));
  const pickable = shown.filter((c) => !c.imported);
  const allPicked = pickable.every((c) => picked.has(c.key)); // also true when nothing shown can be picked
  const selectAll = () => setPicked((s) => new Set([...s, ...pickable.map((c) => c.key)]));
  const addable = (items ?? []).filter((c) => !c.imported).length;

  const submit = async () => {
    setError(null); setBusy(true);
    try {
      const { created, skipped } = source === 'minds' ? await api.importMinds([...picked]) : await api.importAgents([...picked], source);
      await refresh();
      if (skipped.length && !created.length) { setError(`Nothing imported; skipped: ${skipped.join(', ')}`); return; }
      const conv = created[0] && useStore.getState().conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === created[0].id);
      closePanel();
      if (conv) await openConversation(conv.id).catch(() => {});
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const empty = source === 'minds' ? 'No Minds on your HelloMinds account.' : `No agent files in ~/.${source}/agents.`;
  const note = source === 'claude' ? 'Each subagent keeps its name, model and system prompt. Tool allowlists and skills are not carried over.'
    : source === 'codex' ? 'Each agent keeps its name, model, sandbox and instructions, and runs on Codex. MCP servers and skills come from your Codex setup.'
    : source === 'gemini' || source === 'grok' ? `Each agent keeps its name, model and instructions, and runs on ${ENGINES[source].short} in its workspace sandbox. Tool lists and MCP servers in the file are not carried over.`
    : 'Each Mind joins as an agent that keeps its own personality and model. It can chat, but can\'t see or change this project\'s files.';

  return (
    <>
      <div className="px-6 pb-3 shrink-0 space-y-3">
        <div className="import-sources" role="radiogroup" aria-label="Import from">
          {SOURCES.map((x) => (
            <button key={x.id} role="radio" aria-checked={source === x.id} className="card pickable import-source" onClick={() => setSource(x.id)}>
              <span className="import-source-name"><ProviderLogo engine={x.id} size={18} />{x.name}</span>
              <span className="import-source-hint">{x.hint}</span>
            </button>
          ))}
        </div>
        <p className="text-xs text-ink-muted">{note}</p>
      </div>
      <div className="modal-body px-6 pb-3">
        {blocked && <div className="text-ui mb-2 text-danger" role="alert">{blocked}</div>}
        {items === null && <div className="text-ui text-ink-muted">Looking…</div>}
        {items?.length === 0 && !blocked && <div className="text-ui text-ink-muted">{empty}</div>}
        {!!items?.length && (
          <div className="imp-toolbar">
            {items.length > 8 && (
              <label className="search-field imp-search">
                <Icon name="search" size={15} />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={source === 'minds' ? 'Search by name or mind id' : 'Search by name'} aria-label="Search the import list" />
              </label>
            )}
            <span className="imp-count" aria-live="polite">{picked.size} of {addable} selected</span>
            <span className="ml-auto flex gap-3">
              <button className="link-btn text-xs" onClick={selectAll} disabled={allPicked || busy || !!blocked}>Select all{query ? ' shown' : ''}</button>
              <button className="link-btn text-xs" onClick={() => setPicked(new Set())} disabled={picked.size === 0 || busy}>Clear</button>
            </span>
          </div>
        )}
        {!!items?.length && !shown.length && <div className="text-ui py-2 text-ink-muted">Nothing matches “{query}”.</div>}
        <div className="imp-grid">
          {shown.map((c) => (
            <ImportCard key={c.key} item={c} picked={picked.has(c.key)} disabled={busy || !!blocked} onToggle={() => toggle(c.key)}
              cognition={cognition === null ? undefined : cognition[c.key] ?? null} />
          ))}
        </div>
      </div>
      <div className="px-6 pb-5 pt-3 space-y-3 shrink-0 border-t border-line">
        {error && <div className="text-ui text-danger" role="alert">{error}</div>}
        <div className="flex gap-2 justify-end">
          <button onClick={closePanel} className="btn">Cancel</button>
          <button onClick={() => void submit()} className="btn primary" disabled={busy || picked.size === 0 || !!blocked}>
            Import {picked.size > 0 ? `${picked.size} ${source === 'minds' ? 'Mind' : 'agent'}${picked.size === 1 ? '' : 's'}` : ''}
          </button>
        </div>
      </div>
    </>
  );
}

/** How a cognition balance reads: two decimals, a real minus sign. */
const cognitionText = (n: number) => `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}`;

/** A selectable card. The real checkbox is visually hidden but kept, so Tab, Space and screen readers work as before.
 *  A Mind card shows only what tells Minds apart: name, model, short id, and its cognition balance (large, on the right).
 *  `cognition`: undefined while loading, null when it couldn't be read. */
function ImportCard({ item: c, picked, disabled, onToggle, cognition }: { item: Item; picked: boolean; disabled: boolean; onToggle: () => void; cognition: number | null | undefined }) {
  const [copied, setCopied] = useState(false);
  const off = c.imported || disabled;
  const copyId = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    void copyText(c.key, 'Mind id copied').then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); });
  };
  const level = cognition == null ? 'none' : cognition <= 0 ? 'out' : 'ok';
  return (
    <label className="card pickable imp-card" data-kind={c.mind ? 'mind' : 'file'} data-picked={picked && !c.imported} data-added={c.imported} data-off={off}>
      <input type="checkbox" className="sr-only" checked={c.imported || picked} disabled={off} onChange={onToggle} aria-label={`Import ${c.name}`} />
      <span className="imp-avatar" style={{ background: placeholderColor(c.key) }} aria-hidden>{(c.name.trim()[0] ?? '?').toUpperCase()}</span>
      <span className="imp-body">
        <span className="imp-name" title={c.name}>{c.name}</span>
        <span className="imp-facts">
          {c.meta && <span className="pill square" title={`Model: ${c.meta}`}>{c.mind ? c.meta.split('/').pop() : c.meta}</span>}
          {c.mind && (
            <button type="button" className="imp-id" onClick={copyId} title={`${c.key} (click to copy)`} aria-label={`Copy mind id ${c.key}`}>
              {c.key.slice(0, 8)}<Icon name={copied ? 'check' : 'copy'} size={11} />
            </button>
          )}
        </span>
        {!c.mind && c.description && <span className="imp-desc">{c.description}</span>}
      </span>
      {c.mind && (
        <span className="imp-cog" data-level={level} title={level === 'out' ? 'Out of cognition: it won\'t reply until topped up' : 'Cognition balance on HelloMinds'}>
          {cognition === undefined ? <span className="imp-skel" aria-label="Loading cognition" />
            : <span className="imp-cog-num">{cognition === null ? '—' : cognitionText(cognition)}</span>}
          <span className="imp-cog-label">{level === 'out' ? 'cognition · out' : 'cognition'}</span>
        </span>
      )}
      {c.imported ? <span className="pill success flex-none">Added</span>
        : <span className="imp-check" aria-hidden>{picked && <Icon name="check" size={12} />}</span>}
    </label>
  );
}
