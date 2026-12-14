import { useId, useState, type KeyboardEvent } from 'react';
import { FIRST_CHAT_TEAM_TITLE, MAX_DISPLAY_NAME, PORTRAIT_AVATAR, sameAgentName, STARTER_AGENTS, starterPortrait, type Agent, type firstChatRoster, type TeamProposalBlock } from 'shared';
import { api } from '../api.ts';
import { composer } from '../composer.ts';
import { useSetup } from '../setup.ts';
import { useStore } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { OptionRow } from './QuestionCard.tsx';
import { Checkbox } from './ui/Checkbox.tsx';
import { Button, Card, TextField } from './ui/Controls.tsx';

const TASK_OPTIONS = [
  { id: 'new', label: 'Start a new project' },
  { id: 'existing', label: 'Continue on existing project' },
  { id: 'chat', label: 'Just chatting' },
] as const;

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
  const openPanel = useStore((s) => s.openPanel);
  const [selected, setSelected] = useState(() => agents.map(({ name }) => name));
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const advance = async (action: 'team' | 'dismiss-team') => {
    if (busy || (action === 'team' && !selected.length)) return;
    setBusy(true);
    setError(null);
    try {
      setState(await api.advanceSetup(action, action === 'team' ? selected : undefined));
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
        const details = <TeamAgent agent={face} name={name} description={role} />;
        return <li key={name}>{conversationId ? (
          <label className="guided-team-option">
            <Checkbox checked={selected.includes(name)} disabled={busy} aria-label={name}
              onChange={() => setSelected((names) => names.includes(name) ? names.filter((item) => item !== name) : [...names, name])} />
            {details}
          </label>
        ) : <>
          {details}
          {starter && starterMembers && (added
            ? <Button type="button" compact className="starter-added ml-auto inline-flex min-w-20 shrink-0 items-center justify-center gap-1" disabled>
              <Icon name="check" size={13} />Added
            </Button>
            : <Button type="button" compact appearance="primary" className="ml-auto inline-flex min-w-20 shrink-0 items-center justify-center gap-1" aria-label={`Add ${name}`}
              disabled={!!adding} onClick={() => void addAgent(starter.name)}>
              <Icon name="plus" size={13} />{adding === name ? 'Adding…' : 'Add'}
            </Button>)}
        </>}</li>;
      })}
    </ul>
    {conversationId && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" appearance="underlined" className="quiet text-ui font-bold" disabled={busy} onClick={() => void advance('dismiss-team')}>
          Skip for now
        </Button>
        <div className="guided-actions ml-auto justify-end">
          <Button type="button" disabled={busy} onClick={() => openPanel({ kind: 'new', tab: 'templates' })}>View other agents</Button>
          <Button type="button" appearance="primary" disabled={busy || !selected.length} onClick={() => void advance('team')}>
            Add {selected.length} {selected.length === 1 ? 'agent' : 'agents'}
          </Button>
        </div>
      </div>
    </>}
    {error && <p role="alert" className="text-ui text-danger">{error}</p>}
  </Card>;
}

export default function GuidedSetup({ conversationId, step }: { conversationId: string; step: 'name' | 'task' }) {
  const setState = useSetup((s) => s.setState);
  const openPanel = useStore((s) => s.openPanel);
  const [name, setName] = useState('');
  const titleId = useId();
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
  const advance = (action: 'name' | 'finish-task') => void run(async () => {
    setState(await api.advanceSetup(action));
    if (step !== 'name' && useStore.getState().activeId === conversationId) composer.focus?.();
  });

  const errorMessage = error && <p role="alert" className="text-ui text-danger">{error}</p>;
  const choose = (id: (typeof TASK_OPTIONS)[number]['id']) => {
    if (busy) return;
    if (id === 'chat') advance('finish-task');
    else if (id === 'new') openPanel({ kind: 'addWorkspace', moveDm: conversationId, projectMode: 'new' });
    else void run(async () => {
      const { path, info } = await api.pickFolder('Choose the project folder');
      if (path && useStore.getState().activeId === conversationId) {
        openPanel({ kind: 'addWorkspace', moveDm: conversationId, projectMode: 'existing', selectedFolder: { path, info } });
      }
    });
  };
  /** The question card's keys: ↑↓ move, 1–3 pick. */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-row]')];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = rows.indexOf(document.activeElement as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1);
      rows[(next + rows.length) % rows.length]?.focus();
    } else {
      const picked = TASK_OPTIONS[Number(event.key) - 1];
      if (picked) { event.preventDefault(); choose(picked.id); }
    }
  };
  if (step === 'task') return <Card className="guided-setup" large>
    <h2 className="text-lead font-black" id={titleId}>Select an option</h2>
    <div className="qc-list" role="group" aria-labelledby={titleId} onKeyDown={onKeyDown}>
      {TASK_OPTIONS.map(({ id, label }, index) => (
        <OptionRow key={id} index={index} disabled={busy} onClick={() => choose(id)}>
          <span className="qc-label">{label}</span>
        </OptionRow>
      ))}
    </div>
    {errorMessage}
  </Card>;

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
        <Button type="button" onClick={() => advance('name')} disabled={busy}>Skip</Button>
        <Button type="submit" appearance="primary" disabled={busy || !name.trim()}>Save name</Button>
      </div>
    </form>
    {errorMessage}
  </Card>;
}
