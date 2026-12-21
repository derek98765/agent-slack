import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  ENGINES, FIRST_CHAT_TEAM_TITLE, FIRST_CHAT_WORK_TITLE, MAX_DISPLAY_NAME, PORTRAIT_AVATAR, sameAgentName, STARTER_AGENTS, starterPortrait, WORK_OPTIONS,
  type Agent, type AgentEngine, type firstChatRoster, type TeamProposalBlock, type WorkChoice,
} from 'shared';
import { api } from '../api.ts';
import { composer } from '../composer.ts';
import { useSetup } from '../setup.ts';
import { useStore } from '../store.ts';
import { additionMark, newAgentFace } from '../taskChoices.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { OptionRow } from './QuestionCard.tsx';
import { Checkbox } from './ui/Checkbox.tsx';
import { Button, Card, Pill, TextField } from './ui/Controls.tsx';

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

/** `tag`: a pill right after the name (Needs Codex). `dim`: unavailable here, so the face and words fade, not the tag. */
function TeamAgent({ agent, name, description, tag, dim = false }: {
  agent?: Parameters<typeof AgentAvatar>[0]['agent']; name: string; description: string; tag?: ReactNode; dim?: boolean;
}) {
  const fade = dim ? 'team-dim' : '';
  return <>
    <span className={`flex shrink-0 ${fade}`}><AgentAvatar agent={agent} size={43} badge={false} /></span>
    <span className="min-w-0 break-words">
      <span className="flex flex-wrap items-center gap-x-2"><strong className={fade}>{name}</strong>{tag}</span>
      <span className={`block text-ui text-ink-muted ${fade}`}>{description}</span>
    </span>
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
      {proposal.agents.map(({ id, name, reason, add }) => {
        const details = <TeamAgent agent={agents.find((agent) => agent.id === id) ?? (add && newAgentFace(add))} name={name} description={reason}
          tag={add && <Pill className="accent framed">{additionMark(add)}</Pill>} />;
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
        onClick={() => void choose(selected)}>{proposal.agents.some(({ id, add }) => add && selected.includes(id)) ? 'Add and use team' : 'Use selected team'}</Button>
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
        // Its provider isn't connected here: a warning pill by the name, and Connect in the row (once added, neither).
        const blocked = needs && available === false && !added ? needs : null;
        const details = <TeamAgent agent={face} name={name} description={role} dim={!!blocked}
          tag={blocked && <Pill className="warn shrink-0"><Icon name="warning" size={11} />Needs {ENGINES[blocked].short}</Pill>} />;
        const connectButton = blocked && <Button type="button" compact className="ml-auto shrink-0" disabled={!!connecting} onClick={() => void connect(blocked)}>
          {connecting === blocked ? 'Opening Terminal…' : `Connect ${ENGINES[blocked].short}`}
        </Button>;
        return <li key={name}>{conversationId ? (
          <label className="guided-team-option">
            <Checkbox checked={picked.includes(name)} disabled={busy || available !== true} aria-label={name}
              onChange={() => setSelected((names) => names.includes(name) ? names.filter((item) => item !== name) : [...names, name])} />
            {details}
            {connectButton}
          </label>
        ) : <>
          {details}
          {starter && starterMembers && (added
            ? <Button type="button" compact className="starter-added ml-auto inline-flex min-w-20 shrink-0 items-center justify-center gap-1" disabled>
              <Icon name="check" size={13} />Added
            </Button>
            : blocked
            ? connectButton
            : <Button type="button" compact appearance="primary" className="ml-auto inline-flex min-w-20 shrink-0 items-center justify-center gap-1" aria-label={`Add ${name}`}
              disabled={!!adding} onClick={() => void addAgent(starter.name)}>
              <Icon name="plus" size={13} />{adding === name ? 'Adding…' : 'Add'}
            </Button>)}
        </>}</li>;
      })}
    </ul>
    {conversationId && <>
      <div className="guided-actions justify-end">
        <Button type="button" disabled={busy} onClick={() => void advance('dismiss-team')}>Skip for now</Button>
        <Button type="button" appearance="primary" disabled={busy || !picked.length} onClick={() => void advance('team')}>
          Add {picked.length} {picked.length === 1 ? 'agent' : 'agents'}
        </Button>
      </div>
    </>}
    {error && <p role="alert" className="text-ui text-danger">{error}</p>}
  </Card>;
}

/** The work card's rows: "I'll decide later" is its Skip button instead. */
const CARD_OPTIONS = WORK_OPTIONS.filter(({ id }) => id !== 'later');

/** The first chat's work question (`guidedStep: 'work'`): pick any of the three, or Skip (sent as "I'll decide later"). */
export function WorkCard({ conversationId }: { conversationId: string }) {
  const setState = useSetup((s) => s.setState);
  const [work, setWork] = useState<WorkChoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const toggle = (id: WorkChoice) => setWork((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const submit = async (picks: WorkChoice[]) => {
    if (busy || !picks.length) return;
    setBusy(true);
    setError(null);
    try {
      setState(await api.advanceSetup('work', { work: picks }));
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
      onKeyDown={(event) => rowKeys(event, (index) => { if (!busy) toggle(CARD_OPTIONS[index].id); })}>
      {CARD_OPTIONS.map(({ id, label }, index) => (
        <OptionRow key={id} index={index} multi on={work.includes(id)} role="checkbox" aria-checked={work.includes(id)} disabled={busy} onClick={() => toggle(id)}>
          <span className="qc-label">{label}</span>
        </OptionRow>
      ))}
    </div>
    <div className="guided-actions justify-end">
      <Button type="button" disabled={busy} onClick={() => void submit(['later'])}>Skip</Button>
      <Button type="button" appearance="primary" disabled={busy || !work.length} onClick={() => void submit(work)}>Continue</Button>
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
