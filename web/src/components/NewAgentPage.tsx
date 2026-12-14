import { Button, Pill, TextField, Card } from './ui/Controls.tsx';
import { Checkbox } from './ui/Checkbox.tsx';
import { useEffect, useRef, useState } from 'react';
import { ENGINES, engineStatus, nextFreeName, TEMPLATE_CATEGORIES, type Agent, type AgentEngine, type AgentTemplate, type EnginesInfo, type TemplateCategory } from 'shared';
import { api, type ImportSource } from '../api.ts';
import { blurb, matchesSearch, modelLabel } from '../agentsPage.ts';
import { copyText, useMenu } from '../menu.tsx';
import { TemplateFace } from './Avatar.tsx';
import { useStore, type NewAgentTab } from '../store.ts';
import AgentForm from './AgentForm.tsx';
import ProviderLogo from './ProviderLogo.tsx';
import Icon from './Icon.tsx';
import PortraitPanel from './PortraitPanel.tsx';
import { useLeaveGuard } from './DiscardChangesModal.tsx';
import { Skeleton, SkelBox, SkelLines } from './Skeleton.tsx';
import { MINDS_PORTRAIT_URL, NONE_PORTRAIT_URL, startingPortrait } from '../portraits.ts';
import { ask, errText, tell } from '../dialog.tsx';

/** The Templates tab's chips: All, then each category. */
type TemplateChip = 'All' | TemplateCategory;

const TABS: { id: NewAgentTab; label: string; icon: string; title: string }[] = [
  { id: 'custom', label: 'From scratch', icon: 'edit', title: 'Create new agent' },
  { id: 'templates', label: 'Templates', icon: 'grid', title: 'Start from a template' },
  { id: 'import', label: 'Import', icon: 'download', title: 'Import agents' },
];

/** A picked template's form. `key` changes on every fresh pick, so the form starts over. */
interface TemplateForm { template: AgentTemplate; key: number }

/** The create agent page. The side tabs are where you start: a blank form (From scratch), the built-in templates, or
 *  importing agents from Claude Code, Codex, Gemini, Grok or Minds. A picked template opens its form inside the
 *  Templates tab. From scratch and the template each keep their own form, so switching tabs loses nothing. */
export default function NewAgentPage() {
  const panel = useStore((s) => s.panel);
  const closePanel = useStore((s) => s.closePanel);
  const start = panel?.kind === 'new' ? panel : null;
  const channelId = start?.channelId;
  // Opened with a template: its form, inside the Templates tab (Back goes to the grid).
  const [tab, setTab] = useState<NewAgentTab>(start?.template ? 'templates' : start?.tab ?? 'custom');
  const [tpl, setTpl] = useState<TemplateForm | null>(start?.template ? { template: start.template, key: 0 } : null);
  // The Templates tab shows the grid, or the picked template's form (kept while the grid is open).
  const [browsing, setBrowsing] = useState(!start?.template);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<TemplateChip>('All');
  const [scratchPortrait, setScratchPortrait] = useState(() => startingPortrait());
  // Each form's Cancel / Create buttons go under the portrait, in the right column.
  const [scratchActions, setScratchActions] = useState<HTMLDivElement | null>(null);
  const [tplActions, setTplActions] = useState<HTMLDivElement | null>(null);
  const [tplPortrait, setTplPortrait] = useState(() => startingPortrait(start?.template?.id));
  // Whether each form has anything typed in it, so closing (or replacing the template) asks first.
  const scratchTyped = useRef(false);
  const tplTyped = useRef(false);
  const [templates, setTemplates] = useState<AgentTemplate[] | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [engines, setEngines] = useState<EnginesInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.templates().then((d) => setTemplates(d.templates)).catch((e) => { setTemplates([]); setError(e instanceof Error ? e.message : String(e)); });
    api.agents().then(setAgents).catch(() => {});
    api.engines().then(setEngines).catch(() => {});
  }, []);
  // Back, Cancel and leaving from the rail or top bar ask first when either form has something typed in it.
  const { leave, discard } = useLeaveGuard(() => scratchTyped.current || tplTyped.current, closePanel);

  const returnToPicker = () => { if (channelId) useStore.getState().openMembers(channelId, 'add'); };
  const onCreated = channelId ? async (created: Agent[]) => {
    const { addMember, refresh } = useStore.getState();
    const added: Agent[] = [];
    const failures: string[] = [];
    // Each add returns the full channel. Apply them in order so a later response includes the earlier adds.
    for (const agent of created) {
      try {
        await addMember(channelId, agent.id);
        added.push(agent);
      } catch (e) { failures.push(`${agent.name}: ${errText(e)}`); }
    }
    await refresh().catch(() => {});
    if (useStore.getState().panel === start) {
      closePanel();
      useStore.getState().openMembers(channelId);
      if (added.length) useMenu.getState().showToast(added.length === 1
        ? `${added[0].name} added to the channel.`
        : `${added.length} agents added to the channel.`);
      if (failures.length) void tell(failures.join('\n\n'), 'Couldn’t add new agents to the channel');
    }
  } : undefined;

  const pick = async (t: AgentTemplate) => {
    setBrowsing(false);
    // The template already open: back to it as it was left.
    if (tpl?.template.id === t.id) return;
    if (tplTyped.current && !(await ask({ title: `Switch to ${t.name}?`, danger: true, confirmLabel: 'Replace my edits', cancelLabel: 'Keep editing', body: `Your edits to ${tpl?.template.name} are replaced with the ${t.name} template.` }))) { setBrowsing(true); return; }
    // A name already in use gets a number, so the form opens ready to create.
    setTpl({ template: { ...t, name: nextFreeName(t.name, agents.map((a) => a.name)) }, key: (tpl?.key ?? 0) + 1 });
    tplTyped.current = false;
    setTplPortrait(startingPortrait(t.id));
  };
  const onTemplateForm = tab === 'templates' && !!tpl && !browsing;
  const onForm = tab === 'custom' || onTemplateForm;
  const current = TABS.find((x) => x.id === tab)!;

  return (
    <main className="agent-editor">
      <div className="agent-editor-inner">
        {/* On a template's form, Back goes to the template grid (the form keeps its edits). */}
        <Button appearance="link" className="agent-editor-back" onClick={() => (onTemplateForm ? setBrowsing(true) : leave(returnToPicker))}><Icon name="arrow-left" size={14} />Back</Button>
        <header className="agent-editor-head">
          <h1 className="agent-editor-title min-w-0 flex-1">{onTemplateForm ? tpl.template.name : current.title}</h1>
        </header>
        <div className="agent-editor-body new-agent-body">
          <nav className="new-agent-tabs" aria-label="How to start">
            {TABS.map((x) => (
              <Button appearance="plain" key={x.id} className="new-agent-tab" aria-current={tab === x.id ? 'page' : undefined} onClick={() => setTab(x.id)}>
                <Icon name={x.icon} size={14} /><span>{x.label}</span>
              </Button>
            ))}
          </nav>
          <section className="agent-editor-card">
            {/* Both forms stay mounted while hidden, so switching tabs keeps what was typed. */}
            <div hidden={tab !== 'custom'}>
              <AgentForm portrait={scratchPortrait} actionsIn={scratchActions} onCreated={onCreated} onTyped={(v) => { scratchTyped.current = v; }} />
            </div>
            {tpl && (
              <div hidden={!onTemplateForm}>
                <AgentForm key={tpl.key} template={tpl.template} portrait={tplPortrait} actionsIn={tplActions} onCreated={onCreated} onTyped={(v) => { tplTyped.current = v; }} />
              </div>
            )}
            {tab === 'templates' && !onTemplateForm && (
              <TemplatesTab templates={templates} error={error} engines={engines} onPick={pick} query={query} setQuery={setQuery}
                category={category} setCategory={setCategory} current={tpl?.template.id} />
            )}
            {tab === 'import' && <ImportTab engines={engines} onCreated={onCreated} />}
          </section>
          {onForm && (
            <aside className="agent-editor-side">
              {tab === 'custom' ? <PortraitPanel value={scratchPortrait} onChange={setScratchPortrait} /> : <PortraitPanel value={tplPortrait} onChange={setTplPortrait} />}
              <div ref={setScratchActions} hidden={tab !== 'custom'} />
              <div ref={setTplActions} hidden={!onTemplateForm} />
            </aside>
          )}
        </div>
      </div>
      {discard}
    </main>
  );
}

/** The built-in templates as a grid of cards, with category chips and a search box. */
function TemplatesTab({ templates, error, engines, onPick, query, setQuery, category, setCategory, current }: {
  templates: AgentTemplate[] | null; error: string | null; engines: EnginesInfo | null; onPick: (t: AgentTemplate) => void;
  /** Kept by the page, so going back from a template's form finds the same search and chip. */
  query: string; setQuery: (q: string) => void;
  category: TemplateChip; setCategory: (c: TemplateChip) => void;
  /** The template whose form is open (with edits kept), marked on its card. */
  current?: string;
}) {
  const shown = templates?.filter((t) => (category === 'All' || t.category === category) && matchesSearch(t, query)) ?? [];
  return (
    <>
      <div className="tpl-toolbar">
        <div className="tpl-chips" role="group" aria-label="Category">
          {(['All', ...TEMPLATE_CATEGORIES] as const).map((c) => (
            <Button appearance="plain" key={c} className="tpl-chip" aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</Button>
          ))}
        </div>
        <label className="search-field tpl-search">
          <Icon name="search" size={14} />
          <TextField appearance="inline" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search templates" aria-label="Search templates" autoFocus />
        </label>
      </div>
      <div className="pb-6">
        {error && <div className="text-ui text-danger" role="alert">{error}</div>}
        {!templates && (
          <SkelBox label="Loading templates…" className="tpl-grid-sm">
            {Array.from({ length: 6 }, (_, i) => (
              <Card key={i} className="tpl-small" aria-hidden>
                <Skeleton w={79} h={79} shape="lg" />
                <span className="tpl-small-body"><Skeleton h={13} w="55%" /><SkelLines lines={2} seed={i} h={9} /><Skeleton h={14} w={58} className="mt-auto" /></span>
              </Card>
            ))}
          </SkelBox>
        )}
        {templates && !shown.length && <div className="text-ui py-2 text-ink-muted">No {category === 'All' ? '' : `${category} `}template matches “{query}”.</div>}
        <div className="tpl-grid-sm">
          {shown.map((t) => (
            <Card as="button" pickable key={t.id} className="tpl-small" onClick={() => onPick(t)}>
              <TemplateFace template={t} size="large" />
              <span className="tpl-small-body">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="tpl-name truncate">{t.name}</span>
                  {t.id === current && <Pill className="accent ml-auto flex-none">Editing</Pill>}
                </span>
                <span className="tpl-desc">{blurb(t.description)}</span>
                <span className="flex gap-1.5 mt-auto pt-1">
                  <Pill className="square">{modelLabel(t, engines)}</Pill>
                  {t.disallowedTools.includes('Edit') && <Pill className="square">read-only</Pill>}
                  {t.skills.length > 0 && <Pill className="square">{t.skills.length} skills</Pill>}
                </span>
              </span>
            </Card>
          ))}
        </div>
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
/** `source`: the file the agent will be linked to; without one the agent is copied. */
interface Item { key: string; name: string; description: string; meta: string | null; imported: boolean; mind?: boolean; source?: string }

/** Imports agents from Claude Code (~/.claude/agents), Codex (~/.codex/agents), the Gemini and Grok CLIs
 *  (~/.gemini/agents, ~/.grok/agents) or HelloMinds. Minds can only be added this way. */
function ImportTab({ engines, onCreated }: { engines: EnginesInfo | null; onCreated?: (agents: Agent[]) => Promise<void> }) {
  const { closePanel, refresh, openConversation } = useStore();
  const [source, setSource] = useState<Source>('claude');
  const [items, setItems] = useState<Item[] | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  // Minds' cognition balances arrive after the list, one card at a time (one CLI call per Mind). A Mind not in here is
  // still loading until `cognitionDone`; after that it couldn't be read.
  const [cognition, setCognition] = useState<Record<string, number | null>>({});
  const [cognitionDone, setCognitionDone] = useState(false);

  useEffect(() => {
    let live = true;
    setItems(null); setPicked(new Set()); setError(null); setUnavailable(null); setQuery(''); setCognition({}); setCognitionDone(false);
    const stop = new AbortController();
    const fail = (e: unknown) => { if (!live) return; setItems([]); setError(e instanceof Error ? e.message : String(e)); };
    if (source === 'minds') {
      api.importableMinds().then((r) => {
        if (!live) return;
        if (!r.available) setUnavailable(`Minds is not available here: ${r.reason ?? 'the minds CLI was not found'}.`);
        // Not-yet-added first, then by name, so two Minds with one name sit together and their ids tell them apart.
        const list = r.minds.map((m) => ({ key: m.mindId, name: m.name, description: '', meta: m.model, imported: m.imported, mind: true }))
          .sort((a, b) => Number(a.imported) - Number(b.imported) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.key.localeCompare(b.key));
        setItems(list);
        if (r.available && list.length) {
          api.mindCognitions((batch) => live && setCognition((c) => ({ ...c, ...batch })), stop.signal)
            .catch(() => { /* the ones not in show — */ }).finally(() => live && setCognitionDone(true));
        }
      }).catch(fail);
    } else {
      api.importCandidates(source).then((list) => live && setItems(list.map((c) => ({ key: c.file, name: c.name, description: c.description || c.file, meta: c.model, imported: c.imported, source: c.source })))).catch(fail);
    }
    return () => { live = false; stop.abort(); };
  }, [source]);
  // Minds' balances take seconds to read (one call per Mind), so start as soon as the Import tab opens: the server keeps
  // them for five minutes, so the Minds source is usually filled in before it's picked.
  const mindsReady = !!engines?.minds?.available && !!engines.minds.minds.length;
  useEffect(() => {
    if (!mindsReady) return;
    void api.mindCognitions(() => {}).catch(() => { /* the Minds source reads them again */ });
  }, [mindsReady]);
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
      if (created.length && onCreated) { await onCreated(created); return; }
      await refresh();
      if (skipped.length && !created.length) { setError(`Nothing imported; skipped: ${skipped.join(', ')}`); return; }
      const conv = created[0] && useStore.getState().conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === created[0].id);
      closePanel();
      if (conv) await openConversation(conv.id).catch(() => {});
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const empty = source === 'minds' ? 'No Minds on your HelloMinds account.' : `No agent files in ~/.${source}/agents.`;
  const links = items?.some((c) => c.source);
  const note = links ? 'Linked agents keep their instructions, skills and memory in their own folder, shared with Claude Code and Codex: change the file and the agent here follows. Any other agent is copied.'
    : source === 'claude' ? 'Each subagent keeps its name, model and system prompt. Tool allowlists and skills are not carried over.'
    : source === 'codex' ? 'Each agent keeps its name, model, reasoning effort, sandbox and instructions, and runs on Codex. MCP servers and skills come from your Codex setup.'
    : source === 'gemini' || source === 'grok' ? `Each agent keeps its name, model and instructions, and runs on ${ENGINES[source].short} in its project sandbox. Tool lists and MCP servers in the file are not carried over.`
    : 'Each Mind joins as an agent that keeps its own personality and model. It can chat, but can\'t see or change this project\'s files.';

  return (
    <>
      <div className="pb-3 space-y-3">
        <div className="import-sources" role="radiogroup" aria-label="Import from">
          {SOURCES.map((x) => (
            <Card as="button" pickable key={x.id} role="radio" aria-checked={source === x.id} className="import-source" onClick={() => setSource(x.id)}>
              <span className="import-source-name"><ProviderLogo engine={x.id} size={16} />{x.name}</span>
              <span className="import-source-hint">{x.hint}</span>
            </Card>
          ))}
        </div>
        <p className="text-xs text-ink-muted">{note}</p>
      </div>
      <div className="pb-3">
        {blocked && <div className="text-ui mb-2 text-danger" role="alert">{blocked}</div>}
        {items === null && (
          <SkelBox label="Looking…" className="imp-grid">
            {Array.from({ length: 4 }, (_, i) => (
              <Card key={i} className="imp-card" aria-hidden>
                <Skeleton w={18} h={18} />
                <span className="imp-body"><Skeleton h={13} w="50%" /><SkelLines lines={2} seed={i} h={9} /></span>
              </Card>
            ))}
          </SkelBox>
        )}
        {items?.length === 0 && !blocked && <div className="text-ui text-ink-muted">{empty}</div>}
        {!!items?.length && (
          <div className="imp-toolbar">
            {items.length > 8 && (
              <label className="search-field imp-search">
                <Icon name="search" size={14} />
                <TextField appearance="inline" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={source === 'minds' ? 'Search by name or mind id' : 'Search by name'} aria-label="Search the import list" />
              </label>
            )}
            <span className="imp-count" aria-live="polite">{picked.size} of {addable} selected</span>
            <span className="ml-auto flex gap-4">
              <Button appearance="link" className="text-ui" onClick={selectAll} disabled={allPicked || busy || !!blocked}>Select all{query ? ' shown' : ''}</Button>
              <Button appearance="link" className="text-ui" onClick={() => setPicked(new Set())} disabled={picked.size === 0 || busy}>Clear</Button>
            </span>
          </div>
        )}
        {!!items?.length && !shown.length && <div className="text-ui py-2 text-ink-muted">Nothing matches “{query}”.</div>}
        <div className="imp-grid">
          {shown.map((c) => (
            <ImportCard key={c.key} item={c} picked={picked.has(c.key)} disabled={busy || !!blocked} onToggle={() => toggle(c.key)}
              cognition={c.key in cognition ? cognition[c.key] : cognitionDone ? null : undefined} />
          ))}
        </div>
      </div>
      <div className="agent-editor-foot pb-5 pt-3 space-y-3 border-t border-line">
        {error && <div className="text-ui text-danger" role="alert">{error}</div>}
        <div className="flex gap-2 justify-end">
          <Button appearance="primary" onClick={() => void submit()} disabled={busy || picked.size === 0 || !!blocked}>
            Import {picked.size > 0 ? `${picked.size} ${source === 'minds' ? 'Mind' : 'agent'}${picked.size === 1 ? '' : 's'}` : ''}
          </Button>
        </div>
      </div>
    </>
  );
}

/** How a cognition balance reads: two decimals, a real minus sign. */
const cognitionText = (n: number) => `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}`;

/** A selectable card. Its mark is the shared Checkbox, so Tab, Space and screen readers work as before.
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
  const mindsFace = c.mind && MINDS_PORTRAIT_URL;
  const avatarUrl = mindsFace || NONE_PORTRAIT_URL;
  return (
    <Card as="label" pickable className="imp-card" data-kind={c.mind ? 'mind' : 'file'} data-picked={picked && !c.imported} data-added={c.imported} data-off={off}>
      <Checkbox className="imp-check" checked={c.imported || picked} disabled={off} onChange={onToggle} aria-label={`Import ${c.name}`} />
      {avatarUrl && <span className={`imp-avatar portrait-face${mindsFace ? ' minds-face' : ''}`} style={{ backgroundImage: `url("${avatarUrl}")` }} aria-hidden />}
      <span className="imp-body">
        <span className="imp-name" data-tip={c.name}>{c.name}</span>
        <span className="imp-facts">
          {c.meta && <Pill className="square" data-tip={`Model: ${c.meta}`}>{c.mind ? c.meta.split('/').pop() : c.meta}</Pill>}
          {c.source && <Pill className="square" data-tip={`Linked to ${c.source}`}>linked</Pill>}
          {c.mind && (
            <Button appearance="plain" type="button" className="imp-id" onClick={copyId} data-tip={`${c.key} (click to copy)`} aria-label={`Copy mind id ${c.key}`}>
              {c.key.slice(0, 8)}<Icon name={copied ? 'check' : 'copy'} size={10} className={copied ? 'copy-done' : undefined} />
            </Button>
          )}
        </span>
        {!c.mind && c.description && <span className="imp-desc">{c.description}</span>}
      </span>
      {c.mind && (
        <span className="imp-cog" data-level={level} data-tip={level === 'out' ? 'Out of cognition: it won\'t reply until topped up' : 'Cognition balance on HelloMinds'}>
          {cognition === undefined ? <span className="imp-skel" aria-label="Loading cognition" />
            : <span className="imp-cog-num">{cognition === null ? '—' : cognitionText(cognition)}</span>}
          <span className="imp-cog-label">{level === 'out' ? 'cognition · out' : 'cognition'}</span>
        </span>
      )}
      {c.imported && <Pill className="success flex-none">Added</Pill>}
    </Card>
  );
}
