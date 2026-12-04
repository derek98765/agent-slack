import { useState } from 'react';
import { AVATAR_TEMPLATES } from 'shared';
import { api } from '../api.ts';
import { useSetup } from '../setup.ts';
import { useStore } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';
import { Button, Card, TextField } from './ui/Controls.tsx';

export default function GuidedSetup({ conversationId }: { conversationId: string }) {
  const { state, setState } = useSetup();
  const profile = useStore((s) => s.profile);
  const saveProfile = useStore((s) => s.saveProfile);
  const conversations = useStore((s) => s.conversations);
  const openConversation = useStore((s) => s.openConversation);
  const openPanel = useStore((s) => s.openPanel);
  const setView = useStore((s) => s.setView);
  const [name, setName] = useState<string | null>(null);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (state?.page !== 'app' || !state.guidedStep || state.conversationId !== conversationId) return null;
  const step = state.guidedStep;
  const advance = async (action?: () => Promise<void> | void) => {
    setBusy(true); setError(null);
    try { await action?.(); setState(await api.advanceSetup(step)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save this step.'); }
    finally { setBusy(false); }
  };
  const starter = conversations.filter((c) => c.kind === 'direct' && c.members[0] && ['Developer', 'UX UI Designer', 'QA Reviewer'].includes(c.members[0].name));
  return <Card className="guided-setup" large>
    {step === 'name' ? <>
      <h2>What should I call you?</h2>
      <form onSubmit={(e) => {
        e.preventDefault();
        const displayName = (name ?? profile.displayName).trim();
        if (!displayName) return;
        void advance(() => saveProfile({ displayName, ...(avatar !== profile.avatar ? { avatar } : {}) }));
      }}>
        <TextField aria-label="Your name" maxLength={48} required value={name ?? profile.displayName} onChange={(e) => setName(e.target.value)} />
        <fieldset><legend>Avatar</legend>
          <div className="guided-avatars">{AVATAR_TEMPLATES.slice(0, 6).map((item) => <Button compact key={item.id}
            type="button" aria-label={item.id === 'initials' ? 'Initials' : item.id} aria-pressed={avatar === `tpl:${item.id}`}
            onClick={() => setAvatar(`tpl:${item.id}`)}>{item.emoji || 'Aa'}</Button>)}</div>
        </fieldset>
        <div className="guided-actions">
          <Button type="button" onClick={() => void advance()} disabled={busy}>Skip</Button>
          <Button type="submit" appearance="primary" disabled={busy}>Save name</Button>
        </div>
      </form>
    </> : step === 'agents' ? <>
      <h2>Meet your starter agents</h2>
      <p>They’re ready to chat or take on a task whenever you need them.</p>
      <ul>{starter.map((dm) => <li key={dm.id}>
        <Button type="button" appearance="plain" onClick={() => void openConversation(dm.id)}><AgentAvatar agent={dm.members[0]} size={24} />{dm.title}</Button>
      </li>)}</ul>
      <div className="guided-actions">
        <Button type="button" onClick={() => void advance(() => setView('agents'))} disabled={busy}>View more agents</Button>
        <Button type="button" appearance="primary" onClick={() => void advance()} disabled={busy}>Great, thanks</Button>
      </div>
    </> : <>
      <h2>Do you have a project on this Mac?</h2>
      <p>Choose its folder, or stay in My Workspace for now.</p>
      <div className="guided-actions">
        <Button type="button" disabled={busy} onClick={() => void advance()}>Not now</Button>
        <Button type="button" appearance="primary" disabled={busy} onClick={() => openPanel({ kind: 'addWorkspace' })}>Choose a folder</Button>
      </div>
    </>}
    {error && <p role="alert" className="text-danger">{error}</p>}
  </Card>;
}
