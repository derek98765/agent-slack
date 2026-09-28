import { useEffect, useState } from 'react';
import { ASSISTANT_ID, type Message } from 'shared';
import { api } from '../api.ts';
import { checklistSteps, onboardingOver, runAction, useOnboarding, type Step } from '../onboarding.ts';
import { useStore } from '../store.ts';
import { formatWhen } from '../tasks.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { motion } from 'motion/react';
import { fade, listItem, variants } from '../motion.ts';
import { Skeleton, SkelAvatarRow, SkelBox } from './Skeleton.tsx';

/** The main pane when no conversation is open. Someone new gets a short intro and the Getting started checklist; once
 *  every step is done (or they dismiss it) it is a short home: the Assistant and the recent conversations. */
export default function Welcome() {
  const state = useOnboarding((s) => s.state);
  // Steps can tick from anywhere (another tab, the Assistant, the other laptop): look again whenever the page shows.
  useEffect(() => { void useOnboarding.getState().refresh(); }, []);
  return (
    <main className="welcome-page min-w-0 min-h-0 overflow-y-auto">
      <div className="welcome-inner">
        {!state ? <WelcomeSkeleton /> : (
          <motion.div key={onboardingOver(state) ? 'home' : 'start'} {...variants(fade)}>
            {onboardingOver(state) ? <Home /> : <GettingStarted />}
          </motion.div>
        )}
      </div>
    </main>
  );
}

/** Before we know which page it is: a title, a card of rows and the Assistant card's outline. */
function WelcomeSkeleton() {
  return (
    <SkelBox label="Loading…">
      <Skeleton h={28} w={260} />
      <Skeleton h={14} w={420} className="mt-3" />
      <div className="welcome-grid" aria-hidden>
        <section className="card lg welcome-card"><Skeleton h={18} w={180} className="mb-4" /><RecentSkeleton /></section>
        <section className="card lg welcome-card"><Skeleton w={44} h={44} shape="md" /><Skeleton h={12} w="90%" className="mt-3" /><Skeleton h={12} w="70%" className="mt-2" /><Skeleton h={32} w={140} shape="md" className="mt-4" /></section>
      </div>
    </SkelBox>
  );
}

function RecentSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-4 py-1">
      {[0, 1, 2, 3].map((i) => <SkelAvatarRow key={i} size={28} seed={i} />)}
    </div>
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
        <section className="card lg welcome-card" aria-labelledby="getting-started">
          <div className="flex items-baseline gap-2 mb-1">
            <h2 id="getting-started" className="font-black text-lead">Getting started</h2>
            <span className="text-xs text-ink-muted">{done} of {steps.length} done</span>
            <button className="link-btn text-xs ml-auto" onClick={() => void useOnboarding.getState().setDismissed(true)}>Dismiss</button>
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
    <section className="card lg welcome-card assistant-card" aria-label={assistant.name}>
      <AgentAvatar agent={assistant} size={44} />
      <p className="mt-3 text-sm">{lead}</p>
      <p className="mt-1 text-xs text-ink-muted">Try: “Set me up for a web app in ~/Projects/shop.”</p>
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
        <section className="card lg welcome-card" aria-labelledby="recent">
          <h2 id="recent" className="font-black text-lead mb-2">Recent conversations</h2>
          {recent && !rows.length && <p className="text-ui text-ink-muted">Nothing yet. Open a channel or an agent on the left.</p>}
          {!recent && <RecentSkeleton />}
          <ul className="-mx-2">
            {rows.map(({ m, conv }, i) => (
              <motion.li key={conv!.id} variants={listItem} custom={i} initial="initial" animate="animate">
                <button className="welcome-recent" onClick={() => void openConversation(conv!.id)}>
                  {conv!.kind === 'direct' ? <AgentAvatar agent={conv!.members[0]} size={28} /> : <span className="welcome-hash" aria-hidden>#</span>}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="font-bold truncate">{conv!.kind === 'group' ? `#${conv!.title}` : conv!.title}</span>
                      <span className="ml-auto text-2xs shrink-0 text-ink-muted">{formatWhen(m.createdAt)}</span>
                    </span>
                    <span className="block text-xs truncate text-ink-muted">{m.text.split('\n')[0]}</span>
                  </span>
                </button>
              </motion.li>
            ))}
          </ul>
          {dismissed && <button className="link-btn text-xs mt-3" onClick={() => void useOnboarding.getState().setDismissed(false)}>Show Getting started again</button>}
        </section>
        <AssistantCard lead="Tell the Assistant what you're working on: it can add workspaces, agents, teams, channels and tasks for you." />
      </div>
    </>
  );
}
