import { useEffect, useState, type ReactNode } from 'react';
import { ENGINES, type AgentEngine, type SetupDraft, type SetupProviders } from 'shared';
import { api } from '../api.ts';
import { PORTRAITS, portraitUrl } from '../portraits.ts';
import { useSetup } from '../setup.ts';
import { CopyCode } from './CodexSetupModal.tsx';
import Icon from './Icon.tsx';
import ProviderLogo from './ProviderLogo.tsx';
import { Button, Card, Tabs, TextArea, TextField } from './ui/Controls.tsx';
import '../first-run.css';

/** The Manager can run on these; the rest only run other agents. */
const MANAGER_ENGINES = ['claude', 'codex'] as const;
const PROVIDER_GROUPS: { title: string; engines: AgentEngine[] }[] = [
  { title: 'For your Manager and agents', engines: [...MANAGER_ENGINES] },
  { title: 'For other agents (optional)', engines: ['gemini', 'grok', 'minds'] },
];
const choices = { ready: 'Connected', 'sign-in-needed': 'Sign in needed', 'not-installed': 'Not installed' };
const initial = (): SetupDraft => ({
  name: 'Alex',
  description: 'Coordinates your agents and keeps you up to date on their work.',
  avatar: '📋',
  portrait: PORTRAITS[0]?.id ?? null,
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
  const { state, error: loadError, load, setState } = useSetup();
  const [providers, setProviders] = useState<SetupProviders | null>(null);
  const [checking, setChecking] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [selected, setSelected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [repairRequired, setRepairRequired] = useState(false);
  const [repaired, setRepaired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codexAction, setCodexAction] = useState(false);
  const [connected, setConnected] = useState(false);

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
  const portrait = portraitUrl(draft.portrait);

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

  const codexSetup = (installing: boolean) => {
    setCodexAction(true); setError(null);
    const action = installing ? api.installCodex().then(({ ok }) => {
      if (!ok) throw new Error('The Codex install failed. Try the terminal command.');
    }) : api.loginCodex();
    void action.then(() => check(true))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not open Codex setup.'))
      .finally(() => setCodexAction(false));
  };

  const providerList = <>
    {PROVIDER_GROUPS.map((group) => <section key={group.title} className="first-run-providers" aria-label={group.title}>
      <h2>{group.title}</h2>
      {group.engines.map((engine) => {
        const info = providers?.[engine];
        return <Card key={engine} className="first-run-provider">
          <div className="first-run-provider-head">
            <ProviderLogo engine={engine} size={24} />
            <div className="first-run-provider-name">
              <b>{ENGINES[engine].label}</b>
              {info?.state !== 'ready' && <span>{info ? choices[info.state] : 'Checking…'}</span>}
            </div>
            {info?.state === 'ready' && <span className="pill success"><Icon name="check" size={12} />{choices.ready}</span>}
            {engine === 'codex' && info && info.state !== 'ready' && (
              <Button type="button" compact disabled={codexAction} onClick={() => codexSetup(info.state === 'not-installed')}>
                {codexAction ? 'Working…' : info.state === 'not-installed' ? 'Install' : 'Sign in'}
              </Button>
            )}
          </div>
          {/* The Minds sign-in is a sentence, not a command. */}
          {info?.fix && (engine === 'minds' && info.state === 'sign-in-needed'
            ? <p className="first-run-note">{info.fix}</p>
            : <div className="first-run-code"><CopyCode text={info.fix} /></div>)}
        </Card>;
      })}
    </section>)}
  </>;

  const refresh = <Button type="button" className="first-run-refresh" disabled={checking} onClick={() => void check(true)}>
    <Icon name="reload" size={16} />{checking ? 'Checking…' : 'Refresh'}
  </Button>;

  /** Which connected subscription the Manager runs on, and its model. */
  const runsOn = <>
    {ready.length > 1 && <div className="first-run-runs-on">
      <b>Runs on</b>
      <Tabs appearance="segmented" role="radiogroup" aria-label="Runs on">
        {ready.map((engine) => <Button appearance="plain" key={engine} type="button" role="radio" aria-checked={draft.engine === engine}
          onClick={() => { setDraft({ ...draft, engine, model: providers?.[engine].recommended ?? '' }); setSelected(true); }}>{ENGINES[engine].label}</Button>)}
      </Tabs>
    </div>}
    <label>Model<TextField required list="first-run-models" value={draft.model} onChange={(e) => { setDraft({ ...draft, model: e.target.value }); setSelected(true); }} /></label>
    <datalist id="first-run-models">
      {providers?.[draft.engine].models.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
    </datalist>
  </>;

  return (
    <main className={welcome ? 'first-run welcome' : state && connecting ? 'first-run connect' : 'first-run'}>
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
          <p>{repair ? 'The provider for your Manager is unavailable on this Mac. Sign in or choose another provider.'
            : 'Your agents run on the plans you already pay for. Connect Claude or Codex to continue; the rest can wait.'}</p>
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
          <Button appearance="link" onClick={() => { setError(null); setConnected(false); }}>Back</Button>
          <h1>Meet your Manager</h1>
          <p>Your Manager runs your team of AI agents. Say what you need in plain words, and it gets the right agents on it.</p>
          <ul>
            <li>Hands out the work to the agents best suited for it</li>
            <li>Keeps you posted and asks when a decision is yours</li>
            <li>Sets things up for you, like new agents, channels and tasks</li>
          </ul>
          <form className="first-run-form" onSubmit={(e) => { e.preventDefault(); if (usable && !busy) void submit(); }}>
            <div className="first-run-identity">
              <div className="first-run-fields">
                <label>Name<TextField required value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
                <label>Description<TextArea rows={2} value={draft.description} maxLength={2000} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
                <label>Avatar<TextField value={draft.avatar} maxLength={32} onChange={(e) => setDraft({ ...draft, avatar: e.target.value })} /></label>
              </div>
              <div className="first-run-portrait">
                {portrait ? <img src={portrait} alt="Selected portrait" /> : <span>{draft.avatar}</span>}
                <Button type="button" onClick={() => {
                  const next = PORTRAITS.findIndex((item) => item.id === draft.portrait) + 1;
                  setDraft({ ...draft, portrait: PORTRAITS[next]?.id ?? null });
                }}>Change portrait</Button>
              </div>
            </div>
            {runsOn}
            <Button type="submit" appearance="primary" disabled={busy || !usable || !draft.model.trim() || !draft.name.trim()}>
              {busy ? 'Checking your provider…' : 'Create Manager'}
            </Button>
          </form>
        </>}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </div>
    </main>
  );
}
