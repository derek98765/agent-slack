import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import { DEFAULT_MANAGER_NAME, ENGINES, PORTRAIT_AVATAR, type AgentEngine, type SetupDraft, type SetupProviders } from 'shared';
import { api } from '../api.ts';
import { portraitUrl } from '../portraits.ts';
import { useSetup } from '../setup.ts';
import { ContextMenu } from '../menu.tsx';
import { TooltipHost } from '../tooltip.tsx';
import Icon from './Icon.tsx';
import ManagerPortrait, { MANAGER_PORTRAITS } from './ManagerPortrait.tsx';
import ProviderLogo from './ProviderLogo.tsx';
import ProviderSetupModal from './ProviderSetupModal.tsx';
import Select from './Select.tsx';
import { Button, Card, TextArea, TextField } from './ui/Controls.tsx';
import '../first-run.css';

/** The Manager can run on these; the rest only run other agents. */
const MANAGER_ENGINES = ['claude', 'codex'] as const;
const PROVIDER_GROUPS: { title: string; engines: AgentEngine[] }[] = [
  { title: 'Requires at least one', engines: [...MANAGER_ENGINES] },
  { title: 'Optional', engines: ['gemini', 'grok', 'muse', 'minds'] },
];
const choices = { ready: 'Connected', 'sign-in-needed': 'Sign in needed', 'not-installed': 'Not installed' };
/** A card's button: what's left to do. */
const remaining = (engine: AgentEngine, state: 'sign-in-needed' | 'not-installed' | 'ready') =>
  state === 'not-installed' ? 'Install' : engine === 'minds' ? 'Add API key' : 'Sign in';
const initial = (): SetupDraft => ({
  name: DEFAULT_MANAGER_NAME,
  description: 'Coordinates your agents and keeps you up to date on their work.',
  avatar: PORTRAIT_AVATAR,
  portrait: MANAGER_PORTRAITS[0].id,
  engine: 'claude',
  model: 'sonnet',
});

/** The welcome grid's faces, by portrait file, and the cells they sit in (7 across, 3 down): a loose checkerboard. */
const WELCOME_FACES: Record<number, string> = {
  1: 'chris-wong', 3: 'van-chow', 5: 'oscar-yip', 7: 'neville-yiu', 9: 'gwen-ho', 11: 'hip-hop-kid', 13: 'tung-gor', 15: 'venus-lau-1', 17: 'felix-wong', 19: 'keung-mak',
};

function WelcomeGrid() {
  return <div className="first-run-grid" aria-hidden>
    {Array.from({ length: 21 }, (_, cell) => {
      const face = portraitUrl(WELCOME_FACES[cell] && `${WELCOME_FACES[cell]}.webp`);
      return face ? <span key={cell} className="portrait-face" style={{ backgroundImage: `url("${face}")` }} /> : <span key={cell} />;
    })}
  </div>;
}

export default function FirstRun({ children }: { children: ReactNode }) {
  const { state, error: loadError, load, setState, connected } = useSetup();
  const [providers, setProviders] = useState<SetupProviders | null>(null);
  const [checking, setChecking] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [selected, setSelected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [repairRequired, setRepairRequired] = useState(false);
  const [repaired, setRepaired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setting, setSetting] = useState<AgentEngine | null>(null);

  const setConnected = (value: boolean) => useSetup.setState({ connected: value });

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
  const connecting = repair || (setupPage === 'provider' && !connected);
  // Signing in happens in a terminal or another tab: coming back checks again.
  useEffect(() => {
    if (!connecting) return;
    const again = () => void check(true);
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [connecting]);
  if (state?.page === 'app' && !repair) return children;
  const welcome = state?.page === 'welcome';
  const usable = providers?.[draft.engine]?.state === 'ready';
  const ready = MANAGER_ENGINES.filter((engine) => providers?.[engine].state === 'ready');

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      if (welcome) setState(await api.startSetup());
      else {
        setState(await api.completeSetup({ ...draft, repair }));
        setRepaired(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not finish setup.');
    } finally {
      setBusy(false);
    }
  };

  const providerList = <>
    {PROVIDER_GROUPS.map((group) => <section key={group.title} className="first-run-providers" aria-label={group.title}>
      <h2>{group.title}</h2>
      {group.engines.map((engine) => {
        const info = providers?.[engine];
        return <Card key={engine} className="first-run-provider">
          <div className="first-run-provider-head">
            <ProviderLogo engine={engine} size={36} />
            <div className="first-run-provider-name">
              <b>{ENGINES[engine].label}</b>
              {info?.state !== 'ready' && <span>{!info ? 'Checking…' : engine === 'minds' && info.state === 'sign-in-needed' ? 'API key needed' : choices[info.state]}</span>}
            </div>
            {info?.state === 'ready' && <Button type="button" className="first-run-act connected" disabled><Icon name="check" size={16} />{choices.ready}</Button>}
            {info && info.state !== 'ready' && (
              <Button type="button" className={(MANAGER_ENGINES as readonly AgentEngine[]).includes(engine) ? 'first-run-act strong' : 'first-run-act'} aria-label={`${remaining(engine, info.state)}: ${ENGINES[engine].label}`}
                onClick={() => { setSetting(engine); void check(true); }}>
                {remaining(engine, info.state)}
              </Button>
            )}
          </div>
        </Card>;
      })}
    </section>)}
  </>;

  const refresh = <Button type="button" className="first-run-refresh" disabled={checking} onClick={() => void check(true)}>
    <Icon name="reload" size={16} />{checking ? 'Checking…' : 'Refresh'}
  </Button>;

  /** Which connected subscription the Manager runs on, and its model: the create agent page's controls. */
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
            <ProviderLogo engine={engine} size={20} />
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
      <Select aria-label="Model" className="mt-1 max-w-[280px]" value={draft.model} onChange={(model) => { setDraft({ ...draft, model }); setSelected(true); }} options={[
        ...models.map((m) => ({ value: m.id, label: m.label })),
        ...(draft.model && !models.some((m) => m.id === draft.model) ? [{ value: draft.model, label: draft.model }] : []),
      ]} />
    </div>
  </>;

  return (
    <main className={welcome ? 'first-run welcome' : !state ? 'first-run' : connecting ? 'first-run connect' : 'first-run manager'}>
      <div className="first-run-inner">
        {!state ? <>
          <h1>Opening Agent Chat</h1>
          {loadError ? <><p role="alert">{loadError}</p><Button onClick={() => void load()}>Try again</Button></> : <p>Loading…</p>}
        </> : welcome ? <>
          <WelcomeGrid />
          <h1><span aria-hidden>👋</span> Welcome to Agent Chat</h1>
          <p>Give a team of AI agents a place to work together. Start by connecting your AI subscriptions, then meet your Manager.</p>
          <Button appearance="primary" className="first-run-cta" disabled={busy} onClick={() => void submit()}>Get started</Button>
        </> : connecting ? <>
          <h1>{repair ? 'Choose a provider' : 'Connect your AI model subscriptions'}</h1>
          {!repair && <p className="first-run-step">Step 1 of 2</p>}
          {repair && <p>The provider for your Manager is unavailable on this Mac. Sign in or choose another provider.</p>}
          {providerList}
          {repair ? <form className="first-run-form" onSubmit={(e) => { e.preventDefault(); if (usable && !busy) void submit(); }}>
            {runsOn}
            <div className="first-run-actions">
              {refresh}
              <Button type="submit" appearance="primary" disabled={busy || !usable || !draft.model.trim()}>{busy ? 'Checking your provider…' : 'Save provider'}</Button>
            </div>
          </form> : <>
            <div className="first-run-actions">
              {refresh}
              <Button appearance="primary" className="first-run-cta" disabled={!ready.length} aria-describedby="first-run-need" onClick={() => { setError(null); setConnected(true); }}>Continue</Button>
            </div>
            <p id="first-run-need" className="first-run-note">{ready.length ? '' : 'Connect Claude or Codex to continue.'}</p>
          </>}
        </> : <>
          <Button appearance="link" className="first-run-back" onClick={() => { setError(null); setConnected(false); }}><Icon name="arrow-left" size={16} />Back</Button>
          <header>
            <h1>Setup your Manager agent</h1>
            <p className="first-run-step">Step 2 of 2</p>
          </header>
          <div className="first-run-columns">
            <form id="first-run-manager" className="first-run-form" onSubmit={(e) => { e.preventDefault(); if (usable && !busy) void submit(); }}>
              <p>Your Manager runs your team of agents. Say what you need, and it gets the right ones on it.</p>
              <label>Name<TextField required value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
              <label>Description<TextArea rows={4} value={draft.description} maxLength={2000} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
              {runsOn}
              <div className="first-run-submit">
                <Button type="submit" appearance="primary" className="first-run-create" disabled={busy || !usable || !draft.model.trim() || !draft.name.trim()}>
                  {busy ? 'Checking your provider…' : 'Create Now'}
                </Button>
                <p className="first-run-assure"><span aria-hidden><Icon name="check" size={13} stroke={4} /></span>You’ll be able to change these settings anytime.</p>
              </div>
            </form>
            <div className="first-run-side">
              <ManagerPortrait value={draft.portrait} onChange={(id) => setDraft((current) => ({ ...current, portrait: id }))} />
            </div>
          </div>
        </>}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </div>
      <ContextMenu />
      <TooltipHost />
      <AnimatePresence>
        {connecting && setting && providers && <ProviderSetupModal key={setting} engine={setting} info={providers[setting]}
          onCheck={() => void check(true)} onClose={() => setSetting(null)} />}
      </AnimatePresence>
    </main>
  );
}
