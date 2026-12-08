import { Button, IconButton } from './ui/Controls.tsx';
import { useState } from 'react';
import type { WorkspaceInfo } from 'shared';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import Icon from './Icon.tsx';
import { ask } from '../dialog.tsx';
import { resolveMissingFolder } from '../menus.ts';

/** Asks for the workspace's folder on this laptop and saves it. Resolves to false when the user cancelled. */
export async function chooseWorkspaceFolder(ws: WorkspaceInfo, question = `Where is ${ws.name} on this laptop?`): Promise<boolean> {
  const r = await api.pickFolder(question);
  if (!r.path) return false;
  await api.setWorkspacePath(ws.id, r.path);
  await useStore.getState().loadWorkspaces();
  return true;
}

/** The project of the conversation on screen: a channel's, or the one a DM is in (none for No project). */
function useOpenProject(): WorkspaceInfo | undefined {
  return useStore((s) => {
    const active = s.conversations.find((c) => c.id === s.activeId);
    return active?.workspaceId ? s.workspaces.find((w) => w.id === active.workspaceId) : undefined;
  });
}

/** "Where is <name> on this laptop?" for the open conversation's project, when its folder was set on the other laptop only.
 *  The × hides it until the app reloads. */
function NeedsPathBanner() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ws = useOpenProject();
  const { dismissedMissing, dismissMissing } = useStore();
  if (!ws || ws.path !== null || dismissedMissing.includes(`${ws.id}:${ws.path}`)) return null;
  const choose = async () => {
    setBusy(true); setError(null);
    try { await chooseWorkspaceFolder(ws); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="notify-banner warn" role="region" aria-label="Project folder">
      <Icon name="folder" size={16} />
      <span className="min-w-0">
        Where is <b>{ws.name}</b> on this laptop? Agents can't work in it until you pick its folder.
        {error && <span className="block text-danger">{error}</span>}
      </span>
      <Button appearance="primary" compact disabled={busy} onClick={() => void choose()}>{busy ? 'Choosing…' : 'Choose folder…'}</Button>
      <IconButton type="button" className="shrink-0" onClick={() => dismissMissing(ws)} aria-label="Dismiss" data-tip="Dismiss"><Icon name="x" size={14} /></IconButton>
    </div>
  );
}

/** The open conversation's project has a saved folder that was moved or deleted since it was set: one line, the same prompt as its row's warn mark.
 *  "Not now" hides it until the app reloads or the folder is found again; so does cancelling or leaving the prompt (see resolveMissingFolder). */
function MissingFolderBanner() {
  const { dismissedMissing, dismissMissing } = useStore();
  const ws = useOpenProject();
  if (!ws || !ws.missing) return null; // a workspace with no path at all gets NeedsPathBanner instead
  if (dismissedMissing.includes(`${ws.id}:${ws.path}`)) return null; // keyed by path too: fixed, then missing again, shows it again
  const hide = () => dismissMissing(ws);
  return (
    <div className="notify-banner warn" role="region" aria-label="Project folder">
      <Icon name="folder" size={16} />
      <span className="min-w-0 flex flex-1">
        <b className="truncate">{ws.name}</b><span className="shrink-0">'s folder was moved or deleted.</span>
      </span>
      <Button appearance="primary" compact onClick={() => void resolveMissingFolder(ws)}>Fix it…</Button>
      <Button compact onClick={hide}>Not now</Button>
    </div>
  );
}

/** The data sync between laptops, when it needs the user: a conflict to decide, an app update, or no connection. */
function SyncBanner() {
  const sync = useStore((s) => s.sync);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!sync || (sync.state !== 'conflict' && sync.state !== 'update' && sync.state !== 'offline')) return null;
  const keep = async (which: 'this' | 'other') => {
    const other = sync.otherMachine ?? 'the other laptop';
    const ok = which === 'this'
      ? await ask({ title: "Keep this laptop's data?", confirmLabel: "Keep this laptop's", danger: true, body: `What ${other} changed since the last sync is replaced (it's saved as a backup branch in git).` })
      : await ask({ title: `Keep ${other}'s data?`, confirmLabel: `Keep ${other}'s`, danger: true, body: "What this laptop changed since the last sync is replaced (it's saved as a backup branch in git). The page reloads." });
    if (!ok) return;
    setBusy(true); setError(null);
    try { useStore.setState({ sync: await api.resolveSync(which) }); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <div className={`notify-banner ${sync.state === 'offline' ? '' : 'warn'}`} role="region" aria-label="Data sync">
      <Icon name="warning" size={16} />
      <span className="min-w-0">
        {sync.message}
        {error && <span className="block text-danger">{error}</span>}
      </span>
      {sync.state === 'conflict' && <>
        <Button compact disabled={busy} onClick={() => void keep('this')}>Keep this laptop's</Button>
        <Button compact disabled={busy} onClick={() => void keep('other')}>Keep {sync.otherMachine ?? 'the other'}'s</Button>
      </>}
      {sync.state === 'offline' && <Button compact disabled={busy} onClick={() => { setBusy(true); void api.syncNow().then((s) => useStore.setState({ sync: s })).finally(() => setBusy(false)); }}>Try again</Button>}
    </div>
  );
}

export default function LaptopBanners() {
  return <><SyncBanner /><NeedsPathBanner /><MissingFolderBanner /></>;
}
