import { Button, Pill, TextField, Card } from './ui/Controls.tsx';
import { useEffect, useMemo, useState } from 'react';
import { TEMPLATE_CATEGORIES, nextFreeName, type Agent, type AgentTemplate, type EnginesInfo, type TeamPack } from 'shared';
import { api } from '../api.ts';
import { AGENT_SORTS, blurb, matchesSearch, modelLabel, sortAgents, useAgentsPage, type AgentSort, type TemplateChip } from '../agentsPage.ts';
import { MoreButton } from '../menu.tsx';
import { agentMenu, dmOf } from '../menus.ts';
import { useStore } from '../store.ts';
import { AgentAvatar, TemplateFace } from './Avatar.tsx';
import Icon from './Icon.tsx';
import Select from './Select.tsx';
import { ownAgents, useOnboarding } from '../onboarding.ts';
import { AnimatePresence, motion } from 'motion/react';
import { listItem, spring } from '../motion.ts';
import { SkelBox, SkelCard } from './Skeleton.tsx';


/** Every agent, once: each has a DM, and the DM's member is the agent. */
function useAgents(): Agent[] {
  const conversations = useStore((s) => s.conversations);
  return useMemo(() => {
    const seen = new Map<string, Agent>();
    for (const c of conversations) if (c.kind === 'direct' && c.members[0] && !seen.has(c.members[0].id)) seen.set(c.members[0].id, c.members[0]);
    return [...seen.values()];
  }, [conversations]);
}

/** When each agent last replied. Refetched whenever a turn starts or ends, so "Last used" stays current. */
function useLastUsed(): Record<string, string> {
  const running = useStore((s) => Object.keys(s.liveTurns).length);
  const [lastUsed, setLastUsed] = useState<Record<string, string>>({});
  useEffect(() => { api.lastUsed().then(setLastUsed).catch(() => {}); }, [running]);
  return lastUsed;
}

/** The Agents rail item: your agents on top, then the templates and teams to start new ones from. */
export default function AgentsPage() {
  const showAll = useAgentsPage((s) => s.showAll);
  const agents = useAgents();
  const lastUsed = useLastUsed();
  // Opening this page ticks "Meet your agents" on the welcome checklist.
  useEffect(() => { useOnboarding.getState().agentsPageSeen(); }, []);
  return (
    <main className="agents-page">
      <div className="agents-inner">
        {showAll ? <AllAgents agents={agents} lastUsed={lastUsed} /> : <Home agents={agents} lastUsed={lastUsed} />}
      </div>
    </main>
  );
}

function Home({ agents, lastUsed }: { agents: Agent[]; lastUsed: Record<string, string> }) {
  const { openPanel, loaded } = useStore();
  const set = useAgentsPage((s) => s.set);
  const recent = sortAgents(agents, 'used', lastUsed);
  return (
    <>
      <h1 className="agents-title">Agents</h1>
      <section aria-labelledby="your-agents">
        <div className="agents-sec-head">
          <h2 id="your-agents">Your agents</h2>
          <Button compact className="ml-auto inline-flex items-center gap-1.5" onClick={() => openPanel({ kind: 'new', tab: 'import' })}>
            <Icon name="download" size={14} />Import
          </Button>
          <Button compact onClick={() => set({ showAll: true })}>Show all ({agents.length})</Button>
        </div>
        {/* One row: the grid clips every card that doesn't fit on the first line. */}
        <div className="agent-row">
          <Card as="button" pickable className="agent-card new" onClick={() => openPanel({ kind: 'new' })}>
            <span className="agent-card-plus"><Icon name="plus" size={22} /></span>
            <span className="agent-card-name">Create agent</span>
          </Card>
          {!loaded && [0, 1, 2, 3].map((i) => <SkelCard key={i} center face={44} className="agent-card" />)}
          {recent.map((a) => <AgentCard key={a.id} agent={a} still />)}
        </div>
        {loaded && ownAgents(agents).length === 0 && (
          <p className="hint-box mt-3" role="note">
            <Icon name="arrow-down" size={14} /> You only have the admin so far. Pick a template below to create a teammate, or a team to create a few at once.
          </p>
        )}
      </section>
      <Templates />
    </>
  );
}

/** Every agent in a grid, sorted, with a way back. */
function AllAgents({ agents, lastUsed }: { agents: Agent[]; lastUsed: Record<string, string> }) {
  const { sort, set } = useAgentsPage();
  const openPanel = useStore((s) => s.openPanel);
  const sorted = sortAgents(agents, sort, lastUsed);
  return (
    <>
      <Button appearance="link" className="text-ui font-bold inline-flex items-center gap-1" onClick={() => set({ showAll: false })}>
        <Icon name="arrow-left" size={14} />Agents
      </Button>
      <div className="agents-sec-head mt-1">
        <h1 className="agents-title !m-0">Your agents <span className="agents-count">{agents.length}</span></h1>
        <div className="ml-auto flex items-center gap-2 text-ui text-ink-muted">
          <Icon name="sort" size={16} />
          <span>Sort</span>
          <Select aria-label="Sort" className="!w-auto agents-sort-select" value={sort} onChange={(v) => set({ sort: v as AgentSort })}
            options={AGENT_SORTS.map((s) => ({ value: s.id, label: s.label }))} />
        </div>
        <Button appearance="primary" className="agents-new inline-flex items-center gap-1.5" onClick={() => openPanel({ kind: 'new' })}>
          <Icon name="plus" size={18} />Create agent
        </Button>
      </div>
      <div className="agent-grid">
        <AnimatePresence mode="popLayout">
          {sorted.map((a, i) => <AgentCard key={a.id} agent={a} index={i} />)}
        </AnimatePresence>
      </div>
    </>
  );
}

/** Avatar, name, one line, and a green dot while it runs. Click opens the DM; ⋯ opens the agent menu. `still` (the
 *  Agents home row) skips the card's own enter and reorder motion: the row just comes in with the page's fade. */
function AgentCard({ agent, index = 0, still = false }: { agent: Agent; index?: number; still?: boolean }) {
  const running = useStore((s) => Object.values(s.liveTurns).some((t) => t.agentId === agent.id));
  const openConversation = useStore((s) => s.openConversation);
  const openAgent = useStore((s) => s.openAgent);
  const open = () => { const dm = dmOf(agent.id); if (dm) void openConversation(dm.id); else openAgent(agent.id); };
  const body = (
    <>
      <Card as="button" pickable className="agent-card" onClick={open} data-tip={`Open DM with ${agent.name}`}>
        <span className="relative inline-block leading-none">
          <AgentAvatar agent={agent} size={44} />
          {running && <span className="agent-live" aria-label="Running" data-tip="Running" />}
        </span>
        <span className="agent-card-name">{agent.name}{agent.admin && <span className="app-badge light ml-1.5 align-middle" data-tip="The admin: sets up the app and runs every channel">admin</span>}</span>
        <span className="agent-card-desc">{agent.description ? blurb(agent.description) : 'No description'}</span>
      </Card>
      <MoreButton items={() => agentMenu(agent)} label={`${agent.name}: more actions`} />
    </>
  );
  if (still) return <div className="agent-card-wrap">{body}</div>;
  return (
    <motion.div className="agent-card-wrap" layout="position" transition={{ layout: spring }} variants={listItem} custom={index} initial="initial" animate="animate" exit="exit">
      {body}
    </motion.div>
  );
}

/** Category chips, a search box, and the template (or team) cards. Teams (the chip and the team cards) show only
 *  with `showTeams`; they're hidden for now. */
function Templates({ showTeams = false }: { showTeams?: boolean }) {
  const { chip: picked, query, set } = useAgentsPage();
  const chips: TemplateChip[] = ['All', ...TEMPLATE_CATEGORIES, ...(showTeams ? ['Teams' as const] : [])];
  // A Teams chip remembered from before teams were hidden shows everything instead.
  const chip = chips.includes(picked) ? picked : 'All';
  const openPanel = useStore((s) => s.openPanel);
  const agents = useAgents();
  const [data, setData] = useState<{ templates: AgentTemplate[]; packs: TeamPack[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [engines, setEngines] = useState<EnginesInfo | null>(null);
  useEffect(() => {
    api.templates().then(setData).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    api.engines().then(setEngines).catch(() => {});
  }, []);

  const templates = (data?.templates ?? []).filter((t) => (chip === 'All' || chip === t.category) && matchesSearch(t, query));
  const packs = showTeams ? (data?.packs ?? []).filter((p) => (chip === 'All' || chip === 'Teams') && matchesSearch(p, query)) : [];
  const use = (t: AgentTemplate) => openPanel({ kind: 'new', template: { ...t, name: nextFreeName(t.name, agents.map((a) => a.name)) } });
  const byId = (id: string) => data?.templates.find((t) => t.id === id);

  return (
    <section aria-labelledby="templates" className="mt-8">
      <div className="agents-sec-head"><h2 id="templates">Explore our experts</h2></div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="tpl-chips" role="group" aria-label="Category">
          {chips.map((c) => <Button appearance="plain" key={c} className="tpl-chip" aria-pressed={chip === c} onClick={() => set({ chip: c })}>{c}</Button>)}
        </div>
        <label className="search-field ml-auto w-[260px] max-w-full">
          <Icon name="search" size={15} />
          <TextField appearance="inline" value={query} onChange={(e) => set({ query: e.target.value })} placeholder="Search experts" aria-label="Search experts" />
        </label>
      </div>
      {error && <div className="text-ui text-danger" role="alert">{error}</div>}
      {!data && !error && (
        <SkelBox label="Loading experts…" className="tpl-grid-lg">
          {Array.from({ length: 8 }, (_, i) => <SkelCard key={i} className="tpl-big" seed={i} />)}
        </SkelBox>
      )}
      {data && !templates.length && !packs.length && <div className="text-ui text-ink-muted">Nothing matches “{query}”.</div>}
      {templates.length > 0 && (
        <div className="tpl-grid-lg">
          {/* Picking a category or searching: cards that stay glide into place, the rest fade out and in. */}
          <AnimatePresence mode="popLayout">
          {templates.map((t, i) => (
            <motion.div key={t.id} className="grid" layout="position" transition={{ layout: spring }} variants={listItem} custom={i} initial="initial" animate="animate" exit="exit">
            <Card pickable className="tpl-big" role="button" tabIndex={0} onClick={() => use(t)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); use(t); } }}>
              <div className="flex items-center gap-3">
                <TemplateFace template={t} size="medium" />
                <span className="min-w-0 flex-1">
                  <span className="tpl-name">{t.name}</span>
                  <span className="tpl-cat">{t.category}</span>
                </span>
              </div>
              <p className="tpl-desc three">{blurb(t.description)}</p>
              <div className="flex items-center gap-2 mt-auto pt-2">
                <Pill className="square">{modelLabel(t, engines)}</Pill>
                {t.disallowedTools.includes('Edit') && <Pill className="square">read-only</Pill>}
                <Button appearance="primary" compact className="tpl-create ml-auto" onClick={(e) => { e.stopPropagation(); use(t); }}><Icon name="plus" size={14} />Create</Button>
              </div>
            </Card>
            </motion.div>
          ))}
          </AnimatePresence>
        </div>
      )}
      {packs.length > 0 && (
        <>
          {chip === 'All' && <h3 className="tpl-sub mt-6">Teams</h3>}
          <div className="tpl-grid-lg">
            {packs.map((p) => {
              const members = p.templateIds.map(byId).filter((t): t is AgentTemplate => !!t);
              return (
                <Card pickable key={p.id} className="tpl-big" role="button" tabIndex={0} onClick={() => openPanel({ kind: 'team', packId: p.id })}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPanel({ kind: 'team', packId: p.id }); } }}>
                  <div className="flex items-center gap-3">
                    <span className="tpl-face medium">{p.avatar}</span>
                    <span className="min-w-0 flex-1">
                      <span className="tpl-name">{p.name}</span>
                      <span className="tpl-cat">{members.length} agents + admin</span>
                    </span>
                  </div>
                  <p className="tpl-desc three">{p.description}</p>
                  <div className="flex items-center gap-2 mt-auto pt-2">
                    <span className="tpl-members" data-tip={members.map((m) => m.name).join(', ')}>{members.map((m) => m.avatar).join(' ')}</span>
                    <Button appearance="primary" compact className="tpl-create ml-auto" onClick={(e) => { e.stopPropagation(); openPanel({ kind: 'team', packId: p.id }); }}><Icon name="plus" size={14} />Create team</Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
