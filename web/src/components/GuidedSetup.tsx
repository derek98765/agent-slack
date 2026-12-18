import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import {
  ENGINES, FIRST_CHAT_TEAM_TITLE, FIRST_CHAT_WORK_TITLE, MAX_DISPLAY_NAME, PORTRAIT_AVATAR, sameAgentName, STARTER_AGENTS, starterPortrait, WORK_OPTIONS,
  type Agent, type AgentEngine, type firstChatRoster, type TeamProposalBlock, type WorkChoice,
} from 'shared';
import { api } from '../api.ts';
import { composer } from '../composer.ts';
import { useSetup } from '../setup.ts';
import { useStore } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { OptionRow } from './QuestionCard.tsx';
import { Checkbox } from './ui/Checkbox.tsx';
import { Button, Card, TextField } from './ui/Controls.tsx';

/** How long the team card keeps checking a provider after Connect, while the user signs in in Terminal. */
const CONNECT_POLL_MS = 2_500;
const CONNECT_POLL_FOR_MS = 5 * 60_000;

/** The question card's keys on a guided card: ↑↓ move between rows, 1–9 pick that row. */
function rowKeys(event: KeyboardEvent<HTMLDivElement>, pick: (index: number) => void) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-row]')];
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const next = rows.indexOf(document.activeElement as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1);
    rows[(next + rows.length) % rows.length]?.focus();
  } else if (/^[1-9]$/.test(event.key) && Number(event.key) <= rows.length) {
    event.preventDefault();
    pick(Number(event.key) - 1);
  }
}

function TeamAgent({ agent, name, description }: {
  agent?: Parameters<typeof AgentAvatar>[0]['agent']; name: string; description: string;
}) {
  return <>
    <AgentAvatar agent={agent} size={43} badge={false} />
    <span className="min-w-0 break-words"><strong>{name}</strong><span className="block text-ui text-ink-muted">{description}</span></span>
  </>;
}

export function ProjectTeamCard({ proposal, messageId, conversationId, picked }: {
  proposal: TeamProposalBlock; messageId: string; conversationId?: string; picked?: string[];
}) {
  const agents = useStore((s) => s.agents);
  const [selected, setSelected] = useState(() => proposal.agents.map(({ id }) => id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choose = async (ids: string[]) => {
    if (!conversationId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { message } = await api.chooseProjectTeam(conversationId, messageId, ids);
      useStore.getState().handle({ type: 'message.created', message });
      if (useStore.getState().activeId === conversationId) composer.focus?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your team. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return <Card className="guided-team" large>
    <h2 className="text-lead font-black">Suggested team</h2>
    <ul className="first-chat-team" role="list">
      {proposal.agents.map(({ id, name, reason }) => {
        const details = <TeamAgent agent={agents.find((agent) => agent.id === id)} name={name} description={reason} />;
        return <li key={id}>{conversationId ? (
          <label className="guided-team-option">
            <Checkbox checked={selected.includes(id)} aria-label={name} disabled={busy}
              onChange={() => setSelected((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id])} />
            {details}
          </label>
        ) : <>
          {details}
          {picked?.includes(id) && <span className="ml-auto text-ui text-ink-muted shrink-0">Selected</span>}
        </>}</li>;
      })}
    </ul>
    {conversationId ? <div className="flex flex-wrap items-center justify-between gap-2">
      <Button type="button" appearance="underlined" className="quiet text-ui font-bold" disabled={busy} onClick={() => void choose([])}>Skip</Button>
      <Button type="button" appearance="primary" className="ml-auto" disabled={busy || !selected.length}
        onClick={() => void choose(selected)}>Use selected team</Button>
    </div> : picked?.length === 0 ? <p className="text-ui text-ink-muted">Skipped</p> : null}
    {error && <p role="alert" className="text-ui text-danger">{error}</p>}
  </Card>;
}

export function StarterTeamCard({ agents, conversationId, starterMembers }: {
  agents: NonNullable<ReturnType<typeof firstChatRoster>>['agents'];
  conversationId?: string;
  starterMembers?: Agent[];
}) {
  const setState = useSetup((s) => s.setState);
  const providers = useSetup((s) => s.providers);
  const loadProviders = useSetup((s) => s.loadProviders);
  const openPanel = useStore((s) => s.openPanel);
  // Every agent starts ticked; one whose provider isn't connected can't be picked until it is, then ticks itself.
  const [selected, setSelected] = useState(() => agents.map(({ name }) => name));
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<AgentEngine | null>(null);
  const [waitingFor, setWaitingFor] = useState<AgentEngine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const needsOf = (name: string) => STARTER_AGENTS.find(({ agent }) => sameAgentName(agent.name, name))?.agent.needsEngine;
  /** Whether the agent can be made here: true, false (its provider isn't connected), or undefined while unknown. */
  const ready = (name: string) => {
    const engine = needsOf(name);
    return !engine ? true : providers ? providers[engine]?.state === 'ready' : undefined;
  };
  const picked = selected.filter((name) => ready(name) === true);
  const live = !!conversationId || !!starterMembers;
  const needsProvider = live && agents.some(({ name }) => needsOf(name));
  useEffect(() => { if (needsProvider) void loadProviders(); }, [needsProvider, loadProviders]);
  // After Connect, check again every few seconds while the user signs in, until it's ready.
  const waitingReady = waitingFor ? providers?.[waitingFor]?.state === 'ready' : false;
  useEffect(() => {
    if (!waitingFor || waitingReady) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > CONNECT_POLL_FOR_MS) setWaitingFor(null);
      else void loadProviders(true);
    }, CONNECT_POLL_MS);
    return () => clearInterval(timer);
  }, [waitingFor, waitingReady, loadProviders]);
  /** The providers still to connect, each with the agents waiting on it (not yet added). */
  const missing = new Map<AgentEngine, string[]>();
  for (const { name } of agents) {
    const engine = needsOf(name);
    const added = starterMembers?.some((member) => sameAgentName(member.name, name));
    if (engine && ready(name) === false && !added) missing.set(engine, [...missing.get(engine) ?? [], name]);
  }
  const connect = async (engine: AgentEngine) => {
    if (connecting) return;
    setConnecting(engine);
    setError(null);
    try {
      await api.connectSetupProvider(engine);
      setWaitingFor(engine);
      await loadProviders(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : `Could not open ${ENGINES[engine].short} sign-in. Try again.`);
    } finally {
      setConnecting(null);
    }
  };
  const advance = async (action: 'team' | 'dismiss-team') => {
    if (busy || (action === 'team' && !picked.length)) return;
    setBusy(true);
    setError(null);
    try {
      setState(await api.advanceSetup(action, action === 'team' ? { starterNames: picked } : undefined));
      if (useStore.getState().activeId === conversationId) composer.focus?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not continue. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const addAgent = async (name: string) => {
    if (adding) return;
    setAdding(name);
    setError(null);
    try {
      const conversation = await api.addSetupStarter(name);
      useStore.getState().handle({ type: 'conversation.changed', conversation });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the agent. Try again.');
    } finally {
      setAdding(null);
    }
  };

  return <Card className="guided-team" large>
    {conversationId && <h2 className="text-lead font-black">{FIRST_CHAT_TEAM_TITLE}</h2>}
    <ul className="first-chat-team" role="list">
      {agents.map(({ name, role }) => {
        const starter = STARTER_AGENTS.find(({ agent }) => sameAgentName(agent.name, name))?.agent;
        // A welcome from before stage 51 names the old team: those still show their faces, without an Add button.
        const portrait = starterPortrait(name);
        const face = portrait ? { id: name, name, portrait, avatar: PORTRAIT_AVATAR, updatedAt: '' } : undefined;
        const added = starterMembers?.some((member) => sameAgentName(member.name, name));
        const available = ready(name);
        const needs = needsOf(name);
        const details = <TeamAgent agent={face} name={name} description={role} />;
        const needsPill = needs && available === false && <span className="pill ml-auto shrink-0">Needs {ENGINES[needs].short}</span>;
        return <li key={name}>{conversationId ? (
          <label className="guided-team-option">
            <Checkbox checked={picked.includes(name)} disabled={busy || available !== true} aria-label={name}
              onChange={() => setSelected((names) => names.includes(name) ? names.filter((item) => item !== name) : [...names, name])} />
            {details}
            {needsPill}
          </label>
        ) : <>
          {details}
          {starter && starterMembers && (added
            ? <Button type="button" compact className="starter-added ml-auto inline-flex min-w-20 shrink-0 items-center justify-center gap-1" disabled>
              <Icon name="check" size={13} />Added
            </Button>
            : needs && available === false
            ? <Button type="button" compact className="starter-added ml-auto inline-flex min-w-20 shrink-0 items-center justify-center gap-1" aria-label={`Add ${name}`} disabled>
              Needs {ENGINES[needs].short}
            </Button>
            : <Button type="button" compact appearance="primary" className="ml-auto inline-flex min-w-20 shrink-0 items-center justify-center gap-1" aria-label={`Add ${name}`}
              disabled={!!adding} onClick={() => void addAgent(starter.name)}>
              <Icon name="plus" size={13} />{adding === name ? 'Adding…' : 'Add'}
            </Button>)}
        </>}</li>;
      })}
    </ul>
    {[...missing].map(([engine, names]) => <div key={engine} className="hint-box">
      <span className="min-w-0 flex-1">Connect {ENGINES[engine].short} to add {new Intl.ListFormat('en').format(names)}.</span>
      <Button type="button" compact className="shrink-0" disabled={!!connecting} onClick={() => void connect(engine)}>
        {connecting === engine ? 'Opening Terminal…' : `Connect ${ENGINES[engine].short}`}
      </Button>
    </div>)}
    {conversationId && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" appearance="underlined" className="quiet text-ui font-bold" disabled={busy} onClick={() => void advance('dismiss-team')}>
          Skip for now
        </Button>
        <div className="guided-actions ml-auto justify-end">
          <Button type="button" disabled={busy} onClick={() => openPanel({ kind: 'new', tab: 'templates' })}>View other agents</Button>
          <Button type="button" appearance="primary" disabled={busy || !picked.length} onClick={() => void advance('team')}>
            Add {picked.length} {picked.length === 1 ? 'agent' : 'agents'}
          </Button>
        </div>
      </div>
    </>}
    {error && <p role="alert" className="text-ui text-danger">{error}</p>}
  </Card>;
}

/** The first chat's work question (`guidedStep: 'work'`): pick any of the first three, or "I'll decide later" alone. */
export function WorkCard({ conversationId }: { conversationId: string }) {
  const setState = useSetup((s) => s.setState);
  const [work, setWork] = useState<WorkChoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  // "I'll decide later" clears the others, and any other clears it.
  const toggle = (id: WorkChoice) => setWork((current) => current.includes(id)
    ? current.filter((item) => item !== id)
    : id === 'later' ? ['later'] : [...current.filter((item) => item !== 'later'), id]);
  const submit = async () => {
    if (busy || !work.length) return;
    setBusy(true);
    setError(null);
    try {
      setState(await api.advanceSetup('work', { work }));
      if (useStore.getState().activeId === conversationId) composer.focus?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not continue. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return <Card className="guided-setup" large>
    <h2 className="text-lead font-black" id={titleId}>{FIRST_CHAT_WORK_TITLE}</h2>
    <div className="qc-list" role="group" aria-labelledby={titleId}
      onKeyDown={(event) => rowKeys(event, (index) => { if (!busy) toggle(WORK_OPTIONS[index].id); })}>
      {WORK_OPTIONS.map(({ id, label }, index) => (
        <OptionRow key={id} index={index} multi on={work.includes(id)} role="checkbox" aria-checked={work.includes(id)} disabled={busy} onClick={() => toggle(id)}>
          <span className="qc-label">{label}</span>
        </OptionRow>
      ))}
    </div>
    <div className="guided-actions justify-end">
      <Button type="button" appearance="primary" disabled={busy || !work.length} onClick={() => void submit()}>Continue</Button>
    </div>
    {error && <p role="alert" className="text-ui text-danger">{error}</p>}
  </Card>;
}

/** The first chat's name question (`guidedStep: 'name'`). */
export default function GuidedSetup({ conversationId, step }: { conversationId: string; step: 'name' }) {
  const setState = useSetup((s) => s.setState);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not finish that action. Try again.'); }
    finally { setBusy(false); }
  };
  const send = async (text: string) => {
    await api.send(conversationId, text);
    if (useStore.getState().activeId === conversationId) composer.focus?.();
  };
  const skip = () => void run(async () => { setState(await api.advanceSetup(step)); });

  return <Card className="guided-setup" large>
    <form onSubmit={(e) => {
      e.preventDefault();
      if (name.trim()) void run(() => send(`My name is ${name.trim()}`));
    }}>
      <label className="grid gap-2">
        <span className="text-lead font-black">How should I call you?</span>
        <TextField maxLength={MAX_DISPLAY_NAME} required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Enter your nickname here" />
      </label>
      <div className="guided-actions justify-end">
        <Button type="button" onClick={skip} disabled={busy}>Skip</Button>
        <Button type="submit" appearance="primary" disabled={busy || !name.trim()}>Save name</Button>
      </div>
    </form>
    {error && <p role="alert" className="text-ui text-danger">{error}</p>}
  </Card>;
}
