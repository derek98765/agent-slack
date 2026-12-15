import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode, type PointerEvent } from 'react';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import { ENGINES, PORTRAIT_AVATAR, type AgentEngine, type SetupDraft, type SetupProviders } from 'shared';
import { api } from '../api.ts';
import { BACKDROP, GRID_HOVER, camera, fade, sceneFade, setupPanel, setupRow, variants, welcomeCopy, welcomeGrid, welcomeTile, type GridTile, type SetupView, type WelcomeEntry } from '../motion.ts';
import { portraitUrl } from '../portraits.ts';
import { useSetup } from '../setup.ts';
import { ContextMenu } from '../menu.tsx';
import { TooltipHost } from '../tooltip.tsx';
import Icon from './Icon.tsx';
import ManagerStage, { MANAGER_PORTRAITS, type Line } from './ManagerPortrait.tsx';
import ProviderLogo from './ProviderLogo.tsx';
import ProviderSetupModal from './ProviderSetupModal.tsx';
import Select, { type SelectOption } from './Select.tsx';
import { Button, Card, TextField } from './ui/Controls.tsx';
import '../first-run.css';

/** The Manager can run on these; the rest only run other agents. */
const MANAGER_ENGINES = ['claude', 'codex'] as const;
const PROVIDER_GROUPS: { title: string; engines: AgentEngine[] }[] = [
  { title: 'For your Manager (connect at least one)', engines: [...MANAGER_ENGINES] },
  { title: 'For your other agents (optional)', engines: ['gemini', 'grok', 'muse', 'minds'] },
];
const choices = { ready: 'Connected', 'sign-in-needed': 'Sign in needed', 'not-installed': 'Not installed' };
/** A card's button: what's left to do. */
const remaining = (engine: AgentEngine, state: 'sign-in-needed' | 'not-installed' | 'ready') =>
  state === 'not-installed' ? 'Install' : engine === 'minds' ? 'Add API key' : 'Sign in';
const initial = (): SetupDraft => ({
  name: MANAGER_PORTRAITS[0].name,
  description: 'Coordinates your agents and keeps you up to date on their work.',
  avatar: PORTRAIT_AVATAR,
  portrait: MANAGER_PORTRAITS[0].id,
  engine: 'claude',
  model: 'opus',
});

/** A model's name from its id, for one a subscription recommends before it lists its models: gpt-6.2-sol → GPT-6.2 Sol. */
const modelLabel = (id: string) => {
  const [family, version, ...rest] = id.split('-');
  const word = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  return version ? [`${family.toUpperCase()}-${version}`, ...rest.map(word)].join(' ') : word(family);
};

/** The three steps after Welcome, in order, with what the Manager says on each. */
type Step = Exclude<SetupView, 'welcome'>;
const STEPS: Step[] = ['name', 'connect', 'model'];
const LINES: Record<Step, Line> = {
  name: ['Hi, I’m the ', { mark: 'Team Manager.' }, ' I help manage your AI agents.'],
  connect: ['Connect your ', { mark: 'Claude' }, ' or ', { mark: 'Codex' }, ' to continue.'],
  model: ['Lastly, choose a ', { mark: 'model' }, '.'],
};

/** The welcome grid's faces, by portrait file, and the cells they sit in (7 across, 3 down): a loose checkerboard.
 *  The two at the ends of the middle row are only a hint. */
const COLS = 7;
const ROWS = 3;
const WELCOME_FACES: Record<number, string> = {
  1: 'chris-wong', 3: 'van-chow', 5: 'oscar-yip', 7: 'neville-yiu', 9: 'gwen-ho', 11: 'hip-hop-kid', 13: 'gloria-tsui', 15: 'venus-lau-1', 17: 'felix-wong', 19: 'keung-mak',
};
const HINTS = new Set([7, 13]);
const at = (cell: number) => ({ col: cell % COLS, row: Math.floor(cell / COLS) });

/** A fixed 0–1 number per tile and use, so each tile flies the same way every time. */
const seeded = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

/** Where a tile goes while `lifted` (any tile) is hovered: the rest move away from it. The hovered tile itself rises and grows
 *  in CSS (`[data-lifted]`), since the motion library takes a `scale` style as its own. */
function hoverMove(cell: number, lifted: number | null): CSSProperties {
  if (lifted === null || cell === lifted) return {};
  const a = at(cell), b = at(lifted);
  const dx = a.col - b.col, dy = a.row - b.row, d = Math.hypot(dx, dy);
  const push = GRID_HOVER.push * Math.max(0, 1 - (d - 1) / (GRID_HOVER.reach - 1));
  return push ? { translate: `${(dx / d) * push}px ${(dy / d) * push}px` } : {};
}

/** The grid's tiles ripple in from its centre, which is also where Get started zooms in as they fly apart. Hovering a
 *  tile (with a mouse) lifts it and spreads the tiles around it; under reduced motion only its shadow changes. */
function WelcomeGrid({ entry }: { entry: WelcomeEntry }) {
  const mid = { col: (COLS - 1) / 2, row: (ROWS - 1) / 2 };
  const reduced = entry === 'reduced';
  const [lifted, setLifted] = useState<number | null>(null);
  const enter = (cell: number) => (e: PointerEvent) => { if (e.pointerType === 'mouse') setLifted(cell); };
  // How many times further the grid's centre is from the bottom edge than from the top (`drop` in motion.ts). The
  // zoom scales around that centre, so it stays put while the grid zooms.
  const ref = useRef<HTMLDivElement>(null);
  const [drop, setDrop] = useState(1);
  useLayoutEffect(() => {
    const measure = () => {
      // Use the resting layout, independent of the opening camera tilt and zoom.
      const grid = ref.current;
      const cy = grid ? grid.offsetTop + grid.offsetHeight / 2 : 0;
      if (cy > 0) setDrop(Math.min(3, Math.max(1, (window.innerHeight - cy) / cy)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return <motion.div ref={ref} className="first-run-grid" aria-hidden custom={entry} variants={reduced ? fade : welcomeGrid} onPointerLeave={() => setLifted(null)}>
    {Array.from({ length: COLS * ROWS }, (_, cell) => {
      const face = portraitUrl(WELCOME_FACES[cell] && `${WELCOME_FACES[cell]}.webp`);
      const { col, row } = at(cell);
      const dx = col - mid.col, dy = row - mid.row;
      // Fainter toward the edges, as an oval fade would draw it; the two at the ends of the middle row fainter still.
      const r = Math.hypot(dx / (COLS / 2), dy / (ROWS / 2));
      const o = Math.min(1, Math.max(0, (1.35 - r) / 0.8)) * (HINTS.has(cell) ? 0.45 : 1);
      const tile: GridTile = { d: Math.hypot(dx, dy), dx, dy, o, entry, face: !!face,
        lag: seeded(cell + 1), pace: seeded(cell + 31), reach: seeded(cell + 61), drop };
      return <motion.span key={cell} custom={tile} variants={welcomeTile} className={face ? 'portrait-face' : undefined}
        data-lifted={lifted === cell || undefined} data-still={reduced || undefined} onPointerEnter={enter(cell)}
        style={{ ...(face ? { backgroundImage: `url("${face}")` } : {}), ...(reduced ? {} : hoverMove(cell, lifted)) }} />;
    })}
  </motion.div>;
}

export default function FirstRun({ children }: { children: ReactNode }) {
  const { state, error: loadError, load, setState, step } = useSetup();
  const [providers, setProviders] = useState<SetupProviders | null>(null);
  const [checking, setChecking] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [selected, setSelected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [repairRequired, setRepairRequired] = useState(false);
  const [repaired, setRepaired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setting, setSetting] = useState<AgentEngine | null>(null);
  /** 1 going on, -1 going back: whether Welcome zooms back out of the grid. */
  const [dir, setDir] = useState(1);
  const entry: WelcomeEntry = useReducedMotion() ? 'reduced' : dir < 0 ? 'back' : 'open';

  const go = (to: SetupView) => {
    setError(null);
    setDir(to === 'welcome' || STEPS.indexOf(to as Step) < STEPS.indexOf(step as Step) ? -1 : 1);
    useSetup.setState({ step: to });
  };

  /** Another look. On the first step, a name nobody has typed yet (still the old look's own name) follows the look:
   *  Oscar becomes Gloria and back. A typed name stays. */
  const pickLook = (id: string) => setDraft((current) => {
    const from = MANAGER_PORTRAITS.find((p) => p.id === current.portrait);
    const to = MANAGER_PORTRAITS.find((p) => p.id === id);
    const follow = useSetup.getState().step === 'name' && !!from && !!to && current.name === from.name;
    return { ...current, portrait: id, name: follow ? to.name : current.name };
  });

  const check = async (fresh: boolean) => {
    setChecking(true);
    setError(null);
    try { setProviders(await api.setupProviders(fresh)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not check the providers.'); }
    finally { setChecking(false); }
  };

  useEffect(() => { void load(); }, [load]);
  const chiefEngine = state?.page === 'app' ? state.chiefEngine : null;
  const setupPage = state?.page;
  useEffect(() => {
    if (setupPage && (!chiefEngine || chiefEngine === 'claude' || chiefEngine === 'codex')) void check(false);
  }, [setupPage, chiefEngine]);

  useEffect(() => {
    if (!providers || selected) return;
    const engine = providers.claude.state === 'ready' ? 'claude' : providers.codex.state === 'ready' ? 'codex' : null;
    if (engine) setDraft((current) => ({ ...current, engine, model: providers[engine].recommended ?? current.model }));
  }, [providers, selected]);

  const brokenProvider = !!chiefEngine && !!providers && providers[chiefEngine].state !== 'ready';
  useEffect(() => {
    if (brokenProvider) setRepairRequired(true);
  }, [brokenProvider]);
  const repair = !repaired && (repairRequired || brokenProvider);
  const view: SetupView = setupPage === 'welcome' ? 'welcome' : step;
  const connecting = repair || (setupPage === 'provider' && view === 'connect');
  // Signing in happens in a terminal or another tab: coming back checks again.
  useEffect(() => {
    if (!connecting) return;
    const again = () => void check(true);
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [connecting]);
  if (state?.page === 'app' && !repair) return children;
  const usable = providers?.[draft.engine]?.state === 'ready';
  const ready = MANAGER_ENGINES.filter((engine) => providers?.[engine].state === 'ready');

  const start = async () => {
    if (setupPage !== 'welcome') { go('name'); return; }
    setBusy(true); setError(null);
    try {
      const next = await api.startSetup();
      setDir(1);
      useSetup.setState({ step: 'name' });
      setState(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start setup.');
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    setBusy(true); setError(null);
    try {
      setState(await api.completeSetup({ ...draft, repair }));
      setRepaired(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not finish setup.');
    } finally {
      setBusy(false);
    }
  };

  /** One card per provider, in their groups. In the setup scene each group comes in after the one before. */
  const providerList = (scene: boolean) => PROVIDER_GROUPS.map((group) => (
    <motion.section key={group.title} className="first-run-providers" aria-label={group.title} variants={scene ? setupRow : undefined}>
      <h2>{group.title}</h2>
      {group.engines.map((engine) => {
        const info = providers?.[engine];
        const soon = !!ENGINES[engine].comingSoon;
        return <Card key={engine} className="first-run-provider">
          <div className="first-run-provider-head">
            <ProviderLogo engine={engine} size={32} />
            <div className="first-run-provider-name">
              <b>{ENGINES[engine].label}</b>
              {soon ? <span>Coming soon</span> : info?.state !== 'ready' && <span>{!info ? 'Checking…' : engine === 'minds' && info.state === 'sign-in-needed' ? 'API key needed' : choices[info.state]}</span>}
            </div>
            {!soon && info?.state === 'ready' && <Button type="button" className="first-run-act connected" disabled><Icon name="check" size={14} />{choices.ready}</Button>}
            {!soon && info && info.state !== 'ready' && (
              <Button type="button" className={(MANAGER_ENGINES as readonly AgentEngine[]).includes(engine) ? 'first-run-act strong' : 'first-run-act'} aria-label={`${remaining(engine, info.state)}: ${ENGINES[engine].label}`}
                onClick={() => { setSetting(engine); void check(true); }}>
                {remaining(engine, info.state)}
              </Button>
            )}
          </div>
        </Card>;
      })}
    </motion.section>
  ));

  const refresh = <Button type="button" className="first-run-refresh" disabled={checking} onClick={() => void check(true)}>
    <Icon name="reload" size={14} />{checking ? 'Checking…' : 'Refresh'}
  </Button>;

  /** Which connected subscription the Manager runs on, and its model, for Choose a provider: the create agent page's
   *  controls. Setup's step 3 has one list instead (`modelChoices`). */
  const models = providers?.[draft.engine].models ?? [];
  const runsOn = <>
    <div>
      <b id="first-run-engine">Runs on</b>
      <div className="engine-grid mt-1" role="radiogroup" aria-labelledby="first-run-engine">
        {MANAGER_ENGINES.map((engine) => {
          const off = providers?.[engine].state !== 'ready';
          return <Card as="button" pickable key={engine} type="button" role="radio" aria-checked={draft.engine === engine} disabled={off}
            className="engine-card" data-off={off || undefined}
            onClick={() => { setDraft({ ...draft, engine, model: providers?.[engine].recommended ?? '' }); setSelected(true); }}>
            <span className="engine-radio" aria-hidden />
            <ProviderLogo engine={engine} size={18} />
            <span className="min-w-0">
              <span className="engine-card-name">{ENGINES[engine].label}</span>
              <span className="engine-card-sub">{off ? 'Not connected' : ENGINES[engine].provider}</span>
            </span>
          </Card>;
        })}
      </div>
    </div>
    <div>
      <b>Model</b>
      <Select aria-label="Model" className="mt-1 max-w-[252px]" value={draft.model} onChange={(model) => { setDraft({ ...draft, model }); setSelected(true); }} options={[
        ...models.map((m) => ({ value: m.id, label: m.label })),
        ...(draft.model && !models.some((m) => m.id === draft.model) ? [{ value: draft.model, label: draft.model }] : []),
      ]} />
    </div>
  </>;

  /** Step 3's one list: every model of the subscriptions that can run the Manager, named with its subscription
   *  ("Claude Opus", "Codex …") after its logo. The connected ones come first; the others show greyed at the bottom.
   *  Each subscription's recommended model (Opus, Sol) says so, connected or not. A choice sets both the subscription
   *  and the model. A subscription that lists no models yet (Codex not installed) still shows its recommended one. */
  const modelChoices: SelectOption[] = [true, false].flatMap((ready) => MANAGER_ENGINES
    .filter((engine) => (providers?.[engine].state === 'ready') === ready)
    .flatMap((engine) => {
      const info = providers?.[engine];
      const listed = info?.models.length ? info.models : info?.recommended ? [{ id: info.recommended, label: modelLabel(info.recommended) }] : [];
      return listed.map((m): SelectOption => ({
        value: `${engine}|${m.id}`, label: `${ENGINES[engine].short} ${m.label}`, media: <ProviderLogo engine={engine} size={20} />,
        disabled: !ready, tag: m.id === info?.recommended ? 'Recommended' : undefined,
      }));
    }));
  if (draft.model && !modelChoices.some((c) => c.value === `${draft.engine}|${draft.model}`)) {
    modelChoices.push({ value: `${draft.engine}|${draft.model}`, label: `${ENGINES[draft.engine].short} ${draft.model}`, media: <ProviderLogo engine={draft.engine} size={20} /> });
  }

  const modal = <AnimatePresence>
    {connecting && setting && providers && <ProviderSetupModal key={setting} engine={setting} info={providers[setting]}
      onClose={() => { setSetting(null); void check(true); }} />}
  </AnimatePresence>;

  if (!state || repair) return (
    <main className={!state ? 'first-run' : 'first-run connect'}>
      <div className="first-run-inner">
        {!state ? <>
          <h1>Opening Headquartr</h1>
          {loadError ? <><p role="alert">{loadError}</p><Button onClick={() => void load()}>Try again</Button></> : <p>Loading…</p>}
        </> : <>
          <h1>Choose a provider</h1>
          <p>The provider for your Manager is unavailable on this Mac. Sign in or choose another provider.</p>
          {providerList(false)}
          <form className="first-run-form" onSubmit={(e) => { e.preventDefault(); if (usable && !busy) void create(); }}>
            {runsOn}
            <div className="first-run-actions">
              {refresh}
              <Button type="submit" appearance="primary" disabled={busy || !usable || !draft.model.trim()}>{busy ? 'Checking your provider…' : 'Save provider'}</Button>
            </div>
          </form>
        </>}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </div>
      <ContextMenu />
      <TooltipHost />
      {modal}
    </main>
  );

  const n = view === 'welcome' ? 0 : STEPS.indexOf(view) + 1;
  const next = (e: FormEvent) => {
    e.preventDefault();
    if (view === 'name' && draft.name.trim()) go('connect');
    else if (view === 'connect' && ready.length) go('model');
    else if (view === 'model' && usable && !busy && draft.model.trim() && draft.name.trim()) void create();
  };

  /** What each step asks, row by row: the panel brings them in one after another. */
  const rows = view === 'name' ? <>
    <motion.h1 variants={setupRow}>Meet your first agent</motion.h1>
    <motion.label variants={setupRow} className="setup-field">Give your agent a name
      <TextField required autoFocus className="setup-name" placeholder="Enter any name (e.g. Chief of staff)" value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
    </motion.label>
    <motion.div variants={setupRow} className="setup-actions">
      <Button type="submit" appearance="primary" className="setup-cta" disabled={!draft.name.trim()}>Connect your AI<Icon name="arrow-right" size={18} /></Button>
    </motion.div>
  </> : view === 'connect' ? <>
    <motion.h1 variants={setupRow}>Connect your AI subscriptions</motion.h1>
    {providerList(true)}
    <motion.div variants={setupRow} className="setup-actions">
      {refresh}
      <Button type="submit" appearance="primary" className="setup-cta" disabled={!ready.length} aria-describedby="first-run-need">Choose a model<Icon name="arrow-right" size={18} /></Button>
    </motion.div>
    <p id="first-run-need" className="first-run-note">{ready.length ? '' : 'Connect Claude or Codex to continue.'}</p>
  </> : <>
    <motion.h1 variants={setupRow}>Which model should {draft.name.trim()} use?</motion.h1>
    <motion.div variants={setupRow}>
      <b id="first-run-model">Model</b>
      <Select large aria-label="Model" className="mt-1 max-w-[432px]" value={`${draft.engine}|${draft.model}`} options={modelChoices}
        onChange={(choice) => {
          const cut = choice.indexOf('|');
          setDraft({ ...draft, engine: choice.slice(0, cut) as SetupDraft['engine'], model: choice.slice(cut + 1) });
          setSelected(true);
        }} />
    </motion.div>
    <motion.div variants={setupRow} className="setup-actions setup-finish">
      <Button type="submit" appearance="primary" className="setup-cta" disabled={busy || !usable || !draft.model.trim() || !draft.name.trim()}>
        {busy ? 'Checking your provider…' : 'Create now'}
      </Button>
      <p className="first-run-assure"><span aria-hidden><Icon name="check" size={12} stroke={4} /></span>You’ll be able to change these settings anytime.</p>
    </motion.div>
  </>;

  return (
    <MotionConfig reducedMotion="user">
      <main className="first-run scene">
        <div className="setup-backdrop" aria-hidden />
        <AnimatePresence>
          {view === 'welcome' ? <motion.div key="welcome" className="first-run-welcome" initial="initial" animate="animate" exit="exit">
            <WelcomeGrid entry={entry} />
            <motion.div className="first-run-welcome-copy" custom={entry} variants={welcomeCopy}>
              <h1><span aria-hidden>👋</span> Welcome to Headquartr</h1>
              <p>Give a team of AI agents a place to work together. Start by meeting your Manager, then connect your AI subscriptions.</p>
              <Button appearance="primary" className="first-run-cta" disabled={busy} onClick={() => void start()}>Get started</Button>
            </motion.div>
          </motion.div> : <motion.div key="scene" className="setup-scene" {...variants(sceneFade)}>
            {/* Its own copy of the backdrop, so the crossfade is between two whole screens and the portrait always has
                something to blend into: under a fading parent, `multiply` would show its white ground. */}
            <motion.div className="setup-backdrop" aria-hidden initial={false} animate={BACKDROP[view]} transition={camera} />
            <motion.div className="setup-top" {...variants(fade)}>
              <Button appearance="link" className="first-run-back" onClick={() => go(n > 1 ? STEPS[n - 2] : 'welcome')}><Icon name="arrow-left" size={16} />Back</Button>
            </motion.div>
            <ManagerStage step={view} portrait={draft.portrait} line={LINES[view]} onPortrait={pickLook} />
            <div className="setup-panel">
              <motion.div className="setup-meter" {...variants(fade)}>
                <span>Step {n} of {STEPS.length}</span>
                <span className="setup-meter-bars" aria-hidden>{STEPS.map((s, k) => <span key={s} data-on={k < n || undefined} />)}</span>
              </motion.div>
              <AnimatePresence mode="wait">
                <motion.form key={view} className="setup-step" variants={setupPanel} initial="initial" animate="animate" exit="exit" onSubmit={next}>
                  {rows}
                </motion.form>
              </AnimatePresence>
              {error && <p role="alert" className="text-danger">{error}</p>}
            </div>
          </motion.div>}
        </AnimatePresence>
        {view === 'welcome' && error && <p role="alert" className="first-run-welcome-error text-danger">{error}</p>}
        <ContextMenu />
        <TooltipHost />
        {modal}
      </main>
    </MotionConfig>
  );
}
