import { useEffect, useState, type ReactNode } from 'react';
import { ENGINES, type AgentEngine, type SetupDraft, type SetupProviders } from 'shared';
import { api } from '../api.ts';
import { PORTRAITS, portraitUrl } from '../portraits.ts';
import { useSetup } from '../setup.ts';
import ProviderLogo from './ProviderLogo.tsx';
import { Button, Card, TextArea, TextField } from './ui/Controls.tsx';
import '../first-run.css';

const providerIds = ['claude', 'codex', 'gemini', 'grok', 'minds'] as const satisfies readonly AgentEngine[];
const choices = { ready: 'Ready', 'sign-in-needed': 'Sign in needed', 'not-installed': 'Not installed' };
const initial = (): SetupDraft => ({
  name: 'Alex',
  description: 'Coordinates your agents and keeps you up to date on their work.',
  avatar: '📋',
  portrait: PORTRAITS[0]?.id ?? null,
  engine: 'claude',
  model: 'sonnet',
});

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
  const [copied, setCopied] = useState<string | null>(null);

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
  if (state?.page === 'app' && !repair) return children;
  const welcome = state?.page === 'welcome';
  const usable = providers?.[draft.engine]?.state === 'ready';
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

  return (
    <main className="first-run">
      <div className="first-run-inner">
        {!state ? <>
          <h1>Opening Agent Chat</h1>
          {loadError ? <><p role="alert">{loadError}</p><Button onClick={() => void load()}>Try again</Button></> : <p>Loading…</p>}
        </> : welcome ? <>
          <h1>Welcome to Agent Chat</h1>
          <p>Give a team of AI agents a place to work together. Start by setting up your Chief of Staff, then tell it what you want to do.</p>
          <Button appearance="primary" disabled={busy} onClick={() => void submit()}>Get started</Button>
        </> : <>
          <h1>{repair ? 'Choose a provider' : 'Meet your Chief of Staff'}</h1>
          {!repair && <><p>Your Chief of Staff runs your team of AI agents. Say what you need in plain words, and it gets the right agents on it.</p>
            <ul>
              <li>Hands out the work to the agents best suited for it</li>
              <li>Keeps you posted and asks when a decision is yours</li>
              <li>Sets things up for you, like new agents, channels and tasks</li>
            </ul>
          </>}
          {repair && <p>The provider for your Chief of Staff is unavailable on this Mac. Sign in or choose another provider.</p>}
          <form className="first-run-form" onSubmit={(e) => { e.preventDefault(); if (usable && !busy) void submit(); }}>
            {!repair && <div className="first-run-identity">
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
            </div>}
            <fieldset className="first-run-providers">
              <legend>Provider</legend>
              {providerIds.map((engine) => {
                const info = providers?.[engine];
                const selectable = engine === 'claude' || engine === 'codex';
                const label = engine === 'minds' ? 'Unavailable for this role' : !selectable ? 'Coming soon' : null;
                return <Card key={engine} className="first-run-provider">
                  <label>
                    <input type="radio" name="provider" disabled={!selectable || info?.state !== 'ready'} checked={selectable && usable && draft.engine === engine}
                      onChange={() => {
                        if (!selectable) return;
                        setDraft({ ...draft, engine, model: info?.recommended ?? '' }); setSelected(true);
                      }} />
                    <ProviderLogo engine={engine} size={18} />
                    <span>{ENGINES[engine].label}</span>
                    <span>{info ? choices[info.state] : 'Checking…'}{label && ` · ${label}`}</span>
                  </label>
                  {engine === 'codex' && info && info.state !== 'ready' && (
                    <Button type="button" compact disabled={codexAction} onClick={() => {
                      const installing = info.state === 'not-installed';
                      setCodexAction(true); setError(null);
                      const action = installing ? api.installCodex().then(({ ok }) => {
                        if (!ok) throw new Error('The Codex install failed. Try the terminal command.');
                      }) : api.loginCodex();
                      void action.then(() => installing ? check(true) : undefined)
                        .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not open Codex setup.'))
                        .finally(() => setCodexAction(false));
                    }}>{codexAction ? 'Working…' : info.state === 'not-installed' ? 'Install Codex' : 'Sign in to Codex'}</Button>
                  )}
                  {info?.fix && <Button type="button" appearance="link" onClick={() => {
                    void navigator.clipboard.writeText(info.fix!).then(() => setCopied(engine), () => setError('Could not copy the command.'));
                  }}>{copied === engine ? 'Copied' : `Copy ${info.state === 'not-installed' ? 'install command' : 'sign-in instructions'}`}</Button>}
                  {info?.fix && <code>{info.fix}</code>}
                </Card>;
              })}
            </fieldset>
            <Button type="button" appearance="link" disabled={checking} onClick={() => void check(true)}>{checking ? 'Checking…' : 'Check again'}</Button>
            <label>Model<TextField required list="first-run-models" value={draft.model} onChange={(e) => { setDraft({ ...draft, model: e.target.value }); setSelected(true); }} /></label>
            <datalist id="first-run-models">
              {providers?.[draft.engine].models.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </datalist>
            {providers && !usable && <p>Sign in to Claude or Codex, then check again to continue.</p>}
            <Button type="submit" appearance="primary" disabled={busy || !usable || !draft.model.trim() || !draft.name.trim()}>
              {busy ? 'Checking your provider…' : repair ? 'Save provider' : 'Create Chief of Staff'}
            </Button>
          </form>
        </>}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </div>
    </main>
  );
}
