import { useEffect, useLayoutEffect, useRef, type MouseEvent } from 'react';
import AgentPage from './AgentPage.tsx';
import { closeAgentsProfile } from '../nav.ts';
import { onVacation, type Agent } from 'shared';
import { ownAgents } from '../onboarding.ts';
import { Button, Card, TextField } from './ui/Controls.tsx';
import { AGENT_SORTS, STATUS_FILTERS, agentModel, keepOrder, matchesSearch, roleOf, sortAgents, taskLine, useAgentsPage, type AgentSort, type StatusFilter } from '../agentsPage.ts';
import { statusText, useAgentStatuses, useLastUsed, type AgentState, type AgentStatus } from '../agentStatus.ts';
import { MoreButton } from '../menu.tsx';
import { agentMenu } from '../menus.ts';
import { useStore } from '../store.ts';
import { useTasks } from '../tasks.ts';
import { AgentAvatar } from './Avatar.tsx';
import { portraitUrl } from '../portraits.ts';
import ProviderLogo from './ProviderLogo.tsx';
import Icon from './Icon.tsx';
import Select from './Select.tsx';
import { AnimatePresence, motion } from 'motion/react';
import { listItem, spring, stage, type StageMove } from '../motion.ts';
import { SkelBox, Skeleton } from './Skeleton.tsx';

const stateOf = (a: Agent, statuses: Map<string, AgentStatus>): AgentState => statuses.get(a.id)?.state ?? (onVacation(a) ? 'vacation' : 'idle');

/** The faces on the first-teammate banner; the middle one is the largest. */
const TEAMMATE_FACES = ['venus-lau-1', 'chris-wong', 'van-chow', 'felix-wong', 'gwen-ho'];

/** What the grid remembers while a profile is open over it, so Back finds it as it was: the order and the scroll. It
 *  lives as long as the Agents view, so opening the view again starts afresh. */
interface GridMemory { shown: { sort: AgentSort; ids: string[] } | null; scroll: number }

/** The Agents rail item: the grid, or an agent's profile opened from it (the rail stays on Agents, and Back, like the
 *  top bar's back arrow, returns to the grid with its search, chip, sort, order and scroll). */
export default function AgentsView() {
  const profile = useStore((s) => s.agentsProfile);
  const memory = useRef<GridMemory>({ shown: null, scroll: 0 });
  return (
    <AnimatePresence initial={false} mode="popLayout">
      <motion.div key={profile ? `agent:${profile}` : 'grid'} className="grid min-w-0 min-h-0 grid-rows-[minmax(0,1fr)]"
        variants={stage} custom={{ kind: 'fade', dir: 0 } satisfies StageMove} initial="initial" animate="animate" exit="exit">
        {profile ? <AgentPage agentId={profile} onBack={closeAgentsProfile} /> : <AgentsPage memory={memory.current} />}
      </motion.div>
    </AnimatePresence>
  );
}

/** Every agent you have as a card, like a contact list. Search, status chips and a sort over them; Create agent and
 *  Import open the create page (its Templates and Import tabs). */
function AgentsPage({ memory }: { memory: GridMemory }) {
  const { query, status, sort, set } = useAgentsPage();
  const loaded = useStore((s) => s.loaded);
  const openPanel = useStore((s) => s.openPanel);
  const agents = useStore((s) => s.agents);
  const lastUsed = useLastUsed();
  const statuses = useAgentStatuses();
  const loadTasks = useTasks((s) => s.load);
  useEffect(() => { void loadTasks(); }, [loadTasks]);
  // Back from a profile scrolls to where you were.
  const page = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = page.current;
    if (el) el.scrollTop = memory.scroll;
    return () => { if (el) memory.scroll = el.scrollTop; };
  }, [memory]);

  // The order is worked out once (and again when the sort changes); after that cards keep their place while you look,
  // even when a reply comes in. A new agent goes in at its place, a deleted one just leaves.
  const ready = loaded && lastUsed !== null;
  const shown = memory;
  let order: string[] = [];
  if (ready) {
    order = keepOrder(shown.shown?.sort === sort ? shown.shown.ids : null, sortAgents(agents, sort, lastUsed).map((a) => a.id));
    shown.shown = { sort, ids: order };
  }
  const byId = new Map(agents.map((a) => [a.id, a]));
  const matching = order.map((id) => byId.get(id)!).filter((a) => a && matchesSearch(a, query));
  const count = (f: StatusFilter) => (f === 'all' ? matching.length : matching.filter((a) => stateOf(a, statuses) === f).length);
  const visible = status === 'all' ? matching : matching.filter((a) => stateOf(a, statuses) === status);
  const onlyChief = ready && ownAgents(agents).length === 0 && status === 'all' && !query.trim();

  return (
    <main className="agents-page" ref={page}>
      <div className="agents-inner">
        <header className="agents-head">
          <h1 className="agents-title">Agents</h1>
          <div className="agents-head-actions">
            <Button className="agents-new inline-flex items-center gap-1.5" onClick={() => openPanel({ kind: 'new', tab: 'import' })}>
              <Icon name="download" size={16} />Import
            </Button>
            <Button appearance="primary" className="agents-new inline-flex items-center gap-1.5" onClick={() => openPanel({ kind: 'new', tab: 'templates' })}>
              <Icon name="plus" size={16} />Create agent
            </Button>
          </div>
        </header>

        <div className="agents-toolbar">
          <div className="tpl-chips" role="group" aria-label="Status">
            {STATUS_FILTERS.map((f) => (
              <Button appearance="plain" key={f.id} className="tpl-chip" aria-pressed={status === f.id} onClick={() => set({ status: f.id })}>
                {f.label}<span className="tpl-chip-count">{ready ? count(f.id) : '…'}</span>
              </Button>
            ))}
          </div>
          <label className="search-field agents-search">
            <Icon name="search" size={14} />
            <TextField appearance="inline" value={query} onChange={(e) => set({ query: e.target.value })} placeholder="Search agents" aria-label="Search agents" />
          </label>
          <div className="agents-sort">
            <Icon name="sort" size={14} />
            <span>Sort</span>
            <Select aria-label="Sort" className="!w-auto agents-sort-select" value={sort} onChange={(v) => set({ sort: v as AgentSort })}
              options={AGENT_SORTS.map((s) => ({ value: s.id, label: s.label }))} />
          </div>
        </div>

        {!ready ? (
          <SkelBox label="Loading agents…" className="agent-grid">
            {Array.from({ length: 8 }, (_, i) => <AgentCardSkeleton key={i} seed={i} />)}
          </SkelBox>
        ) : visible.length === 0 ? (
          <AgentsEmpty status={status} query={query} onClearSearch={() => set({ query: '' })} onShowAll={() => set({ status: 'all' })}
            onCreate={() => openPanel({ kind: 'new', tab: 'templates' })} />
        ) : (
          <div className="agent-grid">
            {/* Picking a chip, searching or sorting: cards that stay glide into place, the rest fade out and in. */}
            <AnimatePresence mode="popLayout" initial={false}>
              {visible.map((a, i) => <AgentCard key={a.id} agent={a} status={statuses.get(a.id)} index={i} />)}
              {onlyChief && (
                <motion.div key="first" className="agent-first" variants={listItem} custom={visible.length} initial="initial" animate="animate" exit="exit">
                  <div className="agent-first-copy">
                    <span className="agent-first-title">Create your first teammate</span>
                    <span className="agent-first-text">Your Manager runs the team. Pick an expert template, start from scratch or import an agent you already have.</span>
                    <Button className="agent-first-btn mt-2 inline-flex items-center gap-1.5" onClick={() => openPanel({ kind: 'new', tab: 'templates' })}>
                      <Icon name="plus" size={14} />Create agent
                    </Button>
                  </div>
                  <div className="agent-first-faces" aria-hidden>
                    {TEAMMATE_FACES.map((id) => <span key={id} className="tpl-face portrait-face" style={{ backgroundImage: `url("${portraitUrl(`${id}.webp`)}")` }} />)}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </main>
  );
}

/** The grid with nothing in it, like the other empty states (`.empty-pane`): an icon, what is empty and why, and the
 *  one step that brings agents back: clear the search, show every agent, or create the first one. */
function AgentsEmpty({ status, query, onClearSearch, onShowAll, onCreate }: {
  status: StatusFilter; query: string; onClearSearch: () => void; onShowAll: () => void; onCreate: () => void;
}) {
  const q = query.trim();
  const filter = STATUS_FILTERS.find((f) => f.id === status)!.label;
  const copy = q
    ? { icon: 'search', title: 'No matching agents', text: `No agent${status === 'all' ? '' : ` in ${filter}`} matches “${q}”. Try another name or word.`, action: 'Clear search', onAction: onClearSearch }
    : status === 'working' ? { icon: 'users', title: 'No one is working right now', text: 'Agents show here while they work on a task.', action: 'Show all agents', onAction: onShowAll }
    : status === 'idle' ? { icon: 'users', title: 'No one is available right now', text: 'Every agent is working or on vacation. They show here once they’re free.', action: 'Show all agents', onAction: onShowAll }
    : status === 'vacation' ? { icon: 'users', title: 'No one is on vacation', text: 'Agents you set to Not available show here. They take no work until they’re back.', action: 'Show all agents', onAction: onShowAll }
    : { icon: 'users', title: 'No agents yet', text: 'Create an agent from an expert template, from scratch, or import one you already have.', action: 'Create agent', onAction: onCreate };
  return (
    <div className="empty-pane agents-none" role="status">
      <div className="empty-pane-icon"><Icon name={copy.icon} size={22} /></div>
      <div className="grid gap-1 max-w-sm">
        <h2 className="font-black text-lead text-ink">{copy.title}</h2>
        <p>{copy.text}</p>
      </div>
      <Button appearance={copy.action === 'Create agent' ? 'primary' : undefined} className="h-9! px-4!" onClick={copy.onAction}>{copy.action}</Button>
    </div>
  );
}

/** A profile card: the face (a green dot while it works), the name, its role, one status line, what it does, its model,
 *  and a Message button. A click anywhere else opens the profile; the ⋯ (always shown) opens the agent menu. */
function AgentCard({ agent, status, index }: { agent: Agent; status: AgentStatus | undefined; index: number }) {
  const openAgent = useStore((s) => s.openAgent);
  const openConversation = useStore((s) => s.openConversation);
  const state = status?.state ?? (onVacation(agent) ? 'vacation' : 'idle');
  const role = agent.role || roleOf(agent.description);
  const tasks = useTasks((s) => s.tasks);
  const line = taskLine(agent.id, status?.jobs ?? [], tasks);
  const dm = useStore((s) => s.conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === agent.id));
  const message = (e: MouseEvent) => { e.stopPropagation(); if (dm) void openConversation(dm.id); };
  // An agent without a DM can't be messaged yet: the app has no way to start one for an existing agent.
  const noDm = `${agent.name} has no DM yet`;
  return (
    <motion.div className="agent-card-wrap" data-state={state} layout="position" transition={{ layout: spring }} variants={listItem} custom={index} initial="initial" animate="animate" exit="exit">
      <Card pickable className="agent-card" onClick={() => openAgent(agent.id)}>
        {/* The card's keyboard stop and name; a click on it reaches the card's own handler. Then the ⋯ (top right), then
            Message (bottom right): the Tab order follows what you see. */}
        <Button appearance="plain" type="button" className="agent-card-open" aria-label={`View ${agent.name}'s profile`} />
        <MoreButton items={() => agentMenu(agent, { card: true })} label={`${agent.name}: more actions`} />
        <div className="agent-card-head">
          <span className="agent-face-wrap">
            <AgentAvatar agent={agent} size={58} badge={false} className="msg-avatar agent-face" />
            {state === 'working' && <span className="agent-live" aria-hidden />}
          </span>
          <span className="agent-card-id">
            <span className="agent-card-title">
              <span className="agent-card-name">{agent.name}</span>
              {agent.admin && <span className="app-badge light" data-tip="The Manager: sets up the app and runs every channel">Manager</span>}
            </span>
            <span className={`agent-card-role${role ? '' : ' none'}`}>{role || 'No role'}</span>
            <span className="agent-card-status" data-state={state}>
              {state === 'vacation' ? <span className="agent-status-emoji" aria-hidden>🌴</span> : <span className={state === 'working' ? 'agent-status-spinner' : 'agent-status-dot'} aria-hidden />}{statusText({ state })}
            </span>
          </span>
        </div>
        <p className={`agent-card-task${line ? '' : ' none'}`}>
          {line ? <><span className="agent-card-task-label">{line.kind === 'working' ? 'Working on' : 'Last task'}</span><span className="agent-card-task-title">{line.title}{line.more > 0 && ` +${line.more} more`}</span></> : 'Hasn’t taken a task yet'}
        </p>
        <div className="agent-card-foot">
          <span className="agent-model"><ProviderLogo engine={agent.engine} size={16} /><span className="truncate">{agentModel(agent)}</span></span>
          <Button compact className="agent-message inline-flex items-center gap-1.5" onClick={message} aria-disabled={dm ? undefined : true}
            data-tip={dm ? undefined : noDm} aria-description={dm ? undefined : noDm}>
            <Icon name="chat" size={13} />Message
          </Button>
        </div>
      </Card>
    </motion.div>
  );
}

/** A card-shaped placeholder, the real card's height: each bar sits in a line box of the text it stands for (the same
 *  classes, `.agent-skel-line`), two lines of description, and the first card (always the Manager) has its badge
 *  line too. So the grid doesn't jump when the agents arrive. */
function AgentCardSkeleton({ seed }: { seed: number }) {
  const line = (cls: string, w: string) => <span className={`${cls} agent-skel-line`}><Skeleton h={9} w={w} /></span>;
  return (
    <div className="agent-card-wrap" aria-hidden>
      <Card className="agent-card">
        <div className="agent-card-head">
          <Skeleton w={58} h={58} shape="lg" />
          <span className="agent-card-id">
            <span className="agent-card-title">
              {line('agent-card-name', `${50 + ((seed * 13) % 30)}%`)}
              {seed === 0 && <Skeleton h={20} w={94} shape="md" />}
            </span>
            {line('agent-card-role', '40%')}
            {line('agent-card-status', '55%')}
          </span>
        </div>
        <span className="agent-card-task agent-skel-desc">
          {line('', '92%')}
          {line('', `${50 + ((seed * 17) % 35)}%`)}
        </span>
        <div className="agent-card-foot">
          <Skeleton h={18} w={65} shape="md" />
          <Skeleton h={25} w={86} shape="md" className="ml-auto" />
        </div>
      </Card>
    </div>
  );
}
