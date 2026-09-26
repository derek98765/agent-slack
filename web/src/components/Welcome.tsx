import { useEffect, useState } from 'react';
import { ASSISTANT_ID, type Message } from 'shared';
import { api } from '../api.ts';
import { checklistSteps, onboardingOver, runAction, useOnboarding, type Step } from '../onboarding.ts';
import { useStore } from '../store.ts';
import { formatWhen } from '../tasks.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';

/** The main pane when no conversation is open. Someone new gets a short intro and the Getting started checklist; once
 *  every step is done (or they dismiss it) it is a short home: the Assistant and the recent conversations. */
export default function Welcome() {
  const state = useOnboarding((s) => s.state);
  // Steps can tick from anywhere (another tab, the Assistant, the other laptop): look again whenever the page shows.
  useEffect(() => { void useOnboarding.getState().refresh(); }, []);
  return (
    <main className="welcome-page min-w-0 min-h-0 overflow-y-auto">
      <div className="welcome-inner">
        {!state ? null : onboardingOver(state) ? <Home /> : <GettingStarted />}
      </div>
    </main>
  );
}

function GettingStarted() {
  const state = useOnboarding((s) => s.state)!;
  const hasWorkspace = useStore((s) => s.workspaces.length > 0);
  const firstChannelId = useStore((s) => s.conversations.find((c) => c.kind === 'group' && c.workspaceId === s.selectedWorkspaceId)?.id
    ?? s.conversations.find((c) => c.kind === 'group')?.id ?? null);
  const steps = checklistSteps(state, { hasWorkspace, firstChannelId });
  const done = steps.filter((s) => s.done).length;
  // The first step not done yet gets the filled button.
  const next = steps.find((s) => !s.done)?.id;
  return (
    <>
      <h1 className="welcome-title">Welcome to Agent Chat</h1>
      <p className="welcome-lead">Work with AI agents the way you work with a team on Slack.<br />Put them in channels on your projects: the PM hands out the work, and they build and review it together.</p>
      <div className="welcome-grid">
        <section className="welcome-card" aria-labelledby="getting-started">
          <div className="flex items-baseline gap-2 mb-1">
            <h2 id="getting-started" className="font-black text-[17px]">Getting started</h2>
            <span className="text-[13px]" style={{ color: 'var(--ink-muted)' }}>{done} of {steps.length} done</span>
            <button className="link-btn text-[13px] ml-auto" onClick={() => void useOnboarding.getState().setDismissed(true)}>Dismiss</button>
          </div>
          <div className="welcome-progress" aria-hidden><span style={{ width: `${(done / steps.length) * 100}%` }} /></div>
          <ol className="welcome-steps">
            {steps.map((s, i) => <StepRow key={s.id} step={s} n={i + 1} primary={s.id === next} />)}
          </ol>
        </section>
        <AssistantCard lead="Or just tell the Assistant what you're building and it sets this up for you." />
      </div>
    </>
  );
}

function StepRow({ step, n, primary }: { step: Step; n: number; primary: boolean }) {
  return (
    <li className={`welcome-step ${step.done ? 'done' : ''}`}>
      <span className="welcome-step-mark" aria-label={step.done ? 'Done' : `Step ${n}`}>{step.done ? <Icon name="check" size={14} /> : n}</span>
      <span className="min-w-0 flex-1">
        <span className="welcome-step-title">{step.title}</span>
        <span className="welcome-step-text">{step.text}</span>
      </span>
      {!step.done && step.action && (
        <button className={`btn small shrink-0 ${primary ? 'primary' : ''}`} onClick={() => runAction(step.action!)}>{step.action.label}</button>
      )}
    </li>
  );
}

function AssistantCard({ lead }: { lead: string }) {
  const dm = useStore((s) => s.conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === ASSISTANT_ID));
  const openConversation = useStore((s) => s.openConversation);
  const assistant = dm?.members[0];
  if (!dm || !assistant) return null;
  return (
    <section className="welcome-card assistant-card" aria-label={assistant.name}>
      <AgentAvatar agent={assistant} size={44} />
      <p className="mt-3 text-[15px]">{lead}</p>
      <p className="mt-1 text-[13px]" style={{ color: 'var(--ink-muted)' }}>Try: “Set me up for a web app in ~/Projects/shop.”</p>
      <button className="btn primary mt-4" onClick={() => void openConversation(dm.id)}>Open {assistant.name}</button>
    </section>
  );
}

function Home() {
  const conversations = useStore((s) => s.conversations);
  const openConversation = useStore((s) => s.openConversation);
  const dismissed = useOnboarding((s) => s.state?.dismissed && !Object.values(s.state.steps).every(Boolean));
  const [recent, setRecent] = useState<Message[] | null>(null);
  useEffect(() => { api.recent().then(setRecent).catch(() => setRecent([])); }, [conversations.length]);
  const rows = (recent ?? []).map((m) => ({ m, conv: conversations.find((c) => c.id === m.conversationId) })).filter((r) => r.conv);
  return (
    <>
      <h1 className="welcome-title">Home</h1>
      <div className="welcome-grid">
        <section className="welcome-card" aria-labelledby="recent">
          <h2 id="recent" className="font-black text-[17px] mb-2">Recent conversations</h2>
          {recent && !rows.length && <p className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>Nothing yet. Open a channel or an agent on the left.</p>}
          <ul className="-mx-2">
            {rows.map(({ m, conv }) => (
              <li key={conv!.id}>
                <button className="welcome-recent" onClick={() => void openConversation(conv!.id)}>
                  {conv!.kind === 'direct' ? <AgentAvatar agent={conv!.members[0]} size={28} /> : <span className="welcome-hash" aria-hidden>#</span>}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="font-bold truncate">{conv!.kind === 'group' ? `#${conv!.title}` : conv!.title}</span>
                      <span className="ml-auto text-[12px] shrink-0" style={{ color: 'var(--ink-muted)' }}>{formatWhen(m.createdAt)}</span>
                    </span>
                    <span className="block text-[13px] truncate" style={{ color: 'var(--ink-muted)' }}>{m.text.split('\n')[0]}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {dismissed && <button className="link-btn text-[13px] mt-3" onClick={() => void useOnboarding.getState().setDismissed(false)}>Show Getting started again</button>}
        </section>
        <AssistantCard lead="Tell the Assistant what you're working on: it can add workspaces, agents, teams, channels and tasks for you." />
      </div>
    </>
  );
}
