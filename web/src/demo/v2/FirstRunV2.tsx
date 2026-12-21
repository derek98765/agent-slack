import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import { PORTRAIT_AVATAR, sameAgentName, STARTER_AGENTS, type SetupDraft } from 'shared';
import { api } from '../../api.ts';
import Icon from '../../components/Icon.tsx';
import { MANAGER_PORTRAITS, type Line } from '../../components/ManagerPortrait.tsx';
import OpeningScreen from '../../components/OpeningScreen.tsx';
import ProviderLogo from '../../components/ProviderLogo.tsx';
import Select from '../../components/Select.tsx';
import { Button, Card, TextField } from '../../components/ui/Controls.tsx';
import { ContextMenu } from '../../menu.tsx';
import { BACKDROP_V2, camera, fade, greetingScene, fieldUnfold, sceneFade, setupPanel, setupPanelAfterMove, setupRow, variants, welcomeCopy, type SetupViewV2, type WelcomeEntry } from '../../motion.ts';
import { useSetup } from '../../setup.ts';
import { TooltipHost } from '../../tooltip.tsx';
import ConnectModalV2 from './ConnectModalV2.tsx';
import ManagerStageV2 from './ManagerStageV2.tsx';
import { clearProgress, readProgress, saveProgress } from './progress.ts';
import TileWall from './TileWall.tsx';
import type { FailReason } from './providers.ts';
import { MANAGER_ENGINES, useConnections, type ManagerEngine } from './useConnections.ts';
import '../../first-run.css';
import './first-run-v2.css';

const ORDER: SetupViewV2[] = ['welcome', 'greeting', 'connect', 'customize'];
const STEPS = ['connect', 'customize'] as const;
const NAMES: Record<ManagerEngine, string> = { claude: 'Claude Code', codex: 'ChatGPT (Codex)' };
const SHORT: Record<ManagerEngine, string> = { claude: 'Claude', codex: 'ChatGPT' };
const LINES: Record<Exclude<SetupViewV2, 'welcome'>, Line> = {
  greeting: ['Hi, I’m your ', { mark: 'Manager.' }, ' I\u00a0help you run your team of AI\u00a0agents.'],
  connect: ['Which ', { mark: 'AI model' }, ' should I run on?'],
  customize: ['Give me a ', { mark: 'name and a look' }, ' you like.'],
};
const initial = (): SetupDraft => ({
  name: MANAGER_PORTRAITS[0].name, description: 'Coordinates your agents and keeps you up to date on their work.',
  avatar: PORTRAIT_AVATAR, portrait: MANAGER_PORTRAITS[0].id, engine: 'claude', model: '',
});

/** What went wrong with the test message, and what to do about it. */
const failure = (engine: ManagerEngine, reason: FailReason): string => ({
  auth: `Your ${SHORT[engine]} sign-in has expired.`,
  limit: `You’ve reached your ${SHORT[engine]} usage limit. Try again later, or use ${NAMES[engine === 'claude' ? 'codex' : 'claude']}.`,
  offline: `${SHORT[engine]} didn’t reply. Check your internet connection.`,
  model: `Your ${SHORT[engine]} plan doesn’t include a model your Manager can use.`,
})[reason];

/** The proposed first run, shown in /demo.html: Welcome, a greeting, then two steps (connect, customize). */
export default function FirstRunV2({ children }: { children: ReactNode }) {
  const { state, load, setState } = useSetup();
  const [saved] = useState(readProgress);
  const [view, setView] = useState<SetupViewV2>(saved?.view ?? 'welcome');
  const [from, setFrom] = useState<SetupViewV2 | null>(null);
  const [draft, setDraft] = useState<SetupDraft>(() => saved?.draft ?? initial());
  /** What the user picked themselves; until then, the first one that works. */
  const [picked, setPicked] = useState<ManagerEngine | null>(saved?.draft?.model ? saved.draft.engine : null);
  const [connecting, setConnecting] = useState<ManagerEngine | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The model the user picked, while and after it's tested; null while it's the one that replied when connecting. */
  const [modelTest, setModelTest] = useState<{ key: string; result: 'testing' | 'ok' | FailReason } | null>(null);
  const reduced = useReducedMotion();
  const gridSlot = useRef<HTMLDivElement>(null);
  const setup = state?.page !== 'app';
  const { providers, error: checkFailed, check, connection, waitFor, retry, sendTest } = useConnections(setup && view !== 'welcome', connecting);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (setup) saveProgress({ view, draft }); }, [setup, view, draft]);

  const passed = (engine: ManagerEngine) => { const c = connection(engine); return c.is === 'connected' ? c.model : null; };
  const engine = picked
    ?? MANAGER_ENGINES.find((id) => connection(id).is === 'connected')
    ?? MANAGER_ENGINES.find((id) => providers?.[id].state === 'ready') ?? null;
  const works = engine ? passed(engine) : null;
  // The model that replied, until the user picks another.
  const model = draft.model && draft.engine === engine ? draft.model : works ?? '';

  if (!setup) return children;
  if (!state) return <OpeningScreen />;

  const go = (to: SetupViewV2) => { setError(null); setFrom(view); setView(to); };
  const back = () => go(ORDER[ORDER.indexOf(view) - 1]);
  const entry: WelcomeEntry = reduced ? 'reduced' : from ? 'back' : 'open';

  const start = async () => {
    if (state.page !== 'welcome') { go('greeting'); return; }
    setBusy(true); setError(null);
    try { setState(await api.startSetup()); go('greeting'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not start setup.'); }
    finally { setBusy(false); }
  };

  const pick = (id: ManagerEngine) => {
    if (providers?.[id].state !== 'ready') { setConnecting(id); return; }
    if (id !== engine) { setDraft({ ...draft, engine: id, model: '' }); setModelTest(null); }
    setPicked(id);
  };

  const pickLook = (id: string) => setDraft((current) => {
    const before = MANAGER_PORTRAITS.find((p) => p.id === current.portrait);
    const after = MANAGER_PORTRAITS.find((p) => p.id === id);
    return { ...current, portrait: id, name: before && after && current.name === before.name ? after.name : current.name };
  });

  const modelName = (id: ManagerEngine, m: string) => providers?.[id].models.find((x) => x.id === m)?.label ?? m;
  const chooseModel = async (id: ManagerEngine, m: string) => {
    setPicked(id);
    setDraft((current) => ({ ...current, engine: id, model: m }));
    if (passed(id) === m) { setModelTest(null); return; }
    const key = `${id}|${m}`;
    setModelTest({ key, result: 'testing' });
    const reply = await sendTest(id, m);
    // Another model may have been picked meanwhile.
    setModelTest((now) => now?.key === key ? { key, result: reply.ready ? 'ok' : reply.reason } : now);
  };
  const modelProblem = modelTest && modelTest.result !== 'ok' && modelTest.result !== 'testing' && engine
    ? modelTest.result === 'model' ? `Your ${SHORT[engine]} plan doesn’t include ${modelName(engine, model)}.` : failure(engine, modelTest.result)
    : null;

  const name = draft.name.trim();
  const taken = STARTER_AGENTS.find(({ agent }) => sameAgentName(agent.name, name))?.agent.name;
  const ready = !!works && (!modelTest || modelTest.result === 'ok');
  const canCreate = !!name && !taken && ready && !busy;
  const next = async (e: FormEvent) => {
    e.preventDefault();
    if (view === 'connect') { if (ready) go('customize'); return; }
    if (view !== 'customize' || !canCreate || !engine) return;
    setBusy(true); setError(null);
    try {
      const done = await api.completeSetup({ ...draft, name, engine, model });
      clearProgress();
      setState(done);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not finish setup.');
      setBusy(false);
    }
  };

  const option = (id: ManagerEngine) => {
    const now = connection(id);
    const on = engine === id;
    return <Card key={id} pickable large className="v2-option" data-picked={on || undefined} onClick={() => pick(id)}>
      <div className="v2-option-row">
        <label>
          <input type="radio" name="manager-ai" className="sr-only" checked={on} disabled={now.is === 'connect'} onChange={() => pick(id)} />
          <span className="v2-radio" aria-hidden />
          <ProviderLogo engine={id} size={32} />
          <b>{NAMES[id]}</b>
        </label>
        <span role="status" className="v2-option-state" data-state={now.is}>
          {now.is === 'checking' && <><span className="agent-status-spinner" aria-hidden />Checking…</>}
          {now.is === 'connected' && <><Icon name="check" size={14} stroke={3} />Connected</>}
          {now.is === 'connect' && now.waiting && <><span className="agent-status-spinner" aria-hidden />Waiting for sign-in…</>}
        </span>
        {(now.is === 'connect' || now.is === 'failed') && <Button type="button" className={now.is === 'connect' ? 'first-run-act strong' : 'first-run-act'}
          aria-label={now.is === 'connect' ? `Connect ${NAMES[id]}` : undefined}
          onClick={(e) => { e.stopPropagation(); if (now.is === 'connect' || now.reason === 'auth') setConnecting(id); else { setPicked(id); retry(id); } }}>
          {now.is === 'connect' ? 'Connect' : now.reason === 'auth' ? 'Sign in again' : 'Try again'}
        </Button>}
      </div>
      {now.is === 'failed' && <p role="alert" className="v2-option-error"><Icon name="warning" size={14} />{failure(id, now.reason)}</p>}
    </Card>;
  };

  const rows = view === 'connect' ? <>
    <motion.div variants={setupRow} className="v2-head">
      <h1>Connect your AI subscription</h1>
      <p>Choose what your Manager runs on.</p>
    </motion.div>
    <motion.div variants={setupRow}>
      <div className="v2-options" role="radiogroup" aria-label="What your Manager runs on">{MANAGER_ENGINES.map(option)}</div>
      <AnimatePresence initial={false}>
        {engine && works && <motion.div key="model" className="v2-model" {...variants(fieldUnfold)}>
          <div className="setup-field">
            <span>Model</span>
            <Select large aria-label="Model" value={model} onChange={(m) => void chooseModel(engine, m)}
              options={providers![engine].models.map((m) => ({ value: m.id, label: m.label, media: <ProviderLogo engine={engine} size={20} />,
                tag: m.id === providers![engine].recommended ? 'Recommended' : undefined }))} />
            {modelTest?.result === 'testing' && <p role="status" className="v2-option-state"><span className="agent-status-spinner" aria-hidden />Checking that it replies…</p>}
            {modelProblem && <p role="alert" className="v2-field-error">{modelProblem} <Button type="button" appearance="link" onClick={() => void chooseModel(engine, works)}>Use {modelName(engine, works)}</Button></p>}
          </div>
        </motion.div>}
      </AnimatePresence>
    </motion.div>
    <motion.div variants={setupRow} className="setup-actions">
      <Button type="submit" appearance="primary" className="setup-cta" disabled={!ready}>Next<Icon name="arrow-right" size={18} /></Button>
      {checkFailed && <p role="alert" className="text-danger">Couldn’t check your connections. <Button type="button" appearance="link" onClick={() => void check()}>Try again</Button></p>}
    </motion.div>
  </> : <>
    <motion.h1 variants={setupRow}>Customize your Manager</motion.h1>
    <motion.div variants={setupRow} className="setup-field">
      <label htmlFor="v2-name">Name</label>
      <TextField id="v2-name" required autoFocus className="setup-name" placeholder="Enter any name (e.g. Chief of staff)" value={draft.name} maxLength={60}
        aria-invalid={!!taken} aria-describedby={taken ? 'v2-name-error' : undefined} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      {taken && <p id="v2-name-error" role="alert" className="v2-field-error">“{taken}” is the name of an agent you can add later. Choose another name.</p>}
    </motion.div>
    {!works && <motion.div variants={setupRow}>
      {!providers || (engine && connection(engine).is === 'checking')
        ? <p role="status" className="v2-option-state"><span className="agent-status-spinner" aria-hidden />Checking your AI…</p>
        : <p role="alert" className="v2-field-error">Your AI isn’t connected. <Button type="button" appearance="link" onClick={() => go('connect')}>Connect your AI subscription</Button></p>}
    </motion.div>}
    <motion.div variants={setupRow} className="setup-actions setup-finish">
      <Button type="submit" appearance="primary" className="setup-cta" disabled={!canCreate}>{busy ? 'Opening your chat…' : 'Start chatting'}</Button>
      <p className="first-run-assure"><span aria-hidden><Icon name="check" size={12} stroke={4} /></span>You can change settings anytime later.</p>
    </motion.div>
  </>;

  const n = STEPS.indexOf(view as (typeof STEPS)[number]) + 1;
  return (
    <MotionConfig reducedMotion="user">
      <main className="first-run scene">
        <motion.div className="setup-backdrop" aria-hidden initial={false} animate={BACKDROP_V2[view]} transition={camera} />
        <motion.div className="v2-greeting-backdrop" aria-hidden initial={false} animate={{ opacity: view === 'greeting' ? 1 : 0 }} transition={camera} />
        <TileWall view={view} slot={gridSlot} />
        <AnimatePresence>
          {view === 'welcome' ? <motion.div key="welcome" className="first-run-welcome v2" initial="initial" animate="animate" exit="exit">
            <div ref={gridSlot} className="v2-grid-slot" aria-hidden />
            <motion.div className="first-run-welcome-copy v2" custom={entry} variants={welcomeCopy}>
              <h1><span aria-hidden>👋</span> Welcome to Headquartr</h1>
              <p>Give a team of AI agents a place to work together.</p>
              <Button appearance="primary" className="first-run-cta" disabled={busy} onClick={() => void start()}>Get started</Button>
            </motion.div>
          </motion.div> : <motion.div key="scene" className="setup-scene v2" {...variants(greetingScene)}>
            <motion.div className="setup-top" {...variants(sceneFade)}>
              <Button appearance="link" className="first-run-back" onClick={back}><Icon name="arrow-left" size={16} />Back</Button>
            </motion.div>
            <ManagerStageV2 step={view} portrait={draft.portrait} line={LINES[view]} onPortrait={pickLook} />
            <AnimatePresence>
              {view === 'greeting' ? <motion.div key="greet" className="v2-greet" {...variants(from === 'connect' ? fade : sceneFade)}>
                <h1 className="sr-only">Your Manager says hi</h1>
                <Button autoFocus appearance="primary" className="setup-cta" onClick={() => go('connect')}>Next<Icon name="arrow-right" size={18} /></Button>
              </motion.div> : <motion.div key="panel" className="setup-panel" {...variants(from === 'greeting' ? setupPanelAfterMove : setupPanel)}>
                <div className="setup-meter">
                  <span>Step {n} of {STEPS.length}</span>
                  <span className="setup-meter-bars" aria-hidden>{STEPS.map((s, k) => <span key={s} data-on={k < n || undefined} />)}</span>
                </div>
                <AnimatePresence mode="wait">
                  <motion.form key={view} className="setup-step" variants={from === 'greeting' ? setupPanelAfterMove : setupPanel} initial="initial" animate="animate" exit="exit" onSubmit={(e) => void next(e)}>
                    {rows}
                  </motion.form>
                </AnimatePresence>
                {error && <p role="alert" className="text-danger">{error}</p>}
              </motion.div>}
            </AnimatePresence>
          </motion.div>}
        </AnimatePresence>
        {view === 'welcome' && error && <p role="alert" className="first-run-welcome-error text-danger">{error}</p>}
        <ContextMenu />
        <TooltipHost />
        <AnimatePresence>
          {connecting && providers && <ConnectModalV2 key={connecting} engine={connecting} name={NAMES[connecting]} info={providers[connecting]} connection={connection(connecting)}
            onWait={() => waitFor(connecting)}
            onClose={() => { if (providers[connecting].state === 'ready') pick(connecting); setConnecting(null); void check(); }} />}
        </AnimatePresence>
      </main>
    </MotionConfig>
  );
}
