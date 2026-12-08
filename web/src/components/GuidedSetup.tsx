import { useState } from 'react';
import { FIRST_CHAT_TEAM_QUESTION, MAX_DISPLAY_NAME } from 'shared';
import { api } from '../api.ts';
import { composer } from '../composer.ts';
import { useSetup } from '../setup.ts';
import { useStore } from '../store.ts';
import { Button, Card, TextField } from './ui/Controls.tsx';

export default function GuidedSetup({ conversationId, step }: { conversationId: string; step: 'name' | 'team' | 'task' }) {
  const setState = useSetup((s) => s.setState);
  const openPanel = useStore((s) => s.openPanel);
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
  const advance = (action: Parameters<typeof api.advanceSetup>[0]) => void run(async () => {
    setState(await api.advanceSetup(action));
    if (step !== 'name' && useStore.getState().activeId === conversationId) composer.focus?.();
  });

  const errorMessage = error && <p role="alert" className="text-ui text-danger">{error}</p>;
  if (step === 'team') return <>
    <h2 className="text-lead font-black">{FIRST_CHAT_TEAM_QUESTION}</h2>
    <div className="guided-actions">
      <Button type="button" appearance="link" className="quiet" disabled={busy} onClick={() => advance('dismiss-team')}><span className="text-ui font-bold underline">Not now</span></Button>
      <Button type="button" disabled={busy} onClick={() => openPanel({ kind: 'new', tab: 'templates' })}>Browse templates</Button>
      <Button type="button" appearance="primary" disabled={busy} onClick={() => advance('team')}>Add these agents</Button>
    </div>
    {errorMessage}
  </>;

  if (step === 'task') return <Card className="guided-setup" large>
    <h2 className="text-lead font-black">How would you like to get started?</h2>
    <div className="guided-actions">
      <Button type="button" disabled={busy} onClick={() => advance('finish-task')}>Keep chatting</Button>
      <Button type="button" appearance="primary" disabled={busy} onClick={() => openPanel({ kind: 'addWorkspace', moveDm: conversationId, projectMode: 'existing' })}>Start with a project</Button>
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
