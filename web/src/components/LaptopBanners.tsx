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

/** "Where is <name> on this laptop?" for the workspace on screen, when its folder was set on the other laptop only. */
function NeedsPathBanner() {
  const { workspaces, selectedWorkspaceId, conversations, activeId } = useStore();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const active = conversations.find((c) => c.id === activeId);
  const wsId = active?.kind === 'group' ? active.workspaceId : selectedWorkspaceId;
  const ws = workspaces.find((w) => w.id === wsId);
  if (!ws || ws.path !== null) return null;
  const choose = async () => {
    setBusy(true); setError(null);
    try { await chooseWorkspaceFolder(ws); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="notify-banner warn" role="region" aria-label="Workspace folder">
      <Icon name="folder" size={18} />
      <span className="min-w-0">
        Where is <b>{ws.name}</b> on this laptop? Agents can't work in it until you pick its folder.
        {error && <span className="block text-danger">{error}</span>}
      </span>
      <button className="btn primary small" disabled={busy} onClick={() => void choose()}>{busy ? 'Choosing…' : 'Choose folder…'}</button>
    </div>
  );
}

/** The workspace on screen has a saved folder that was moved or deleted since it was set: one line, the same prompt as switching to it.
 *  "Not now" hides it until the app reloads or the folder is found again; so does cancelling or leaving the prompt (see resolveMissingFolder). */
function MissingFolderBanner() {
  const { workspaces, selectedWorkspaceId, conversations, activeId, dismissedMissing, dismissMissing } = useStore();
  const active = conversations.find((c) => c.id === activeId);
  const wsId = active?.kind === 'group' ? active.workspaceId : selectedWorkspaceId;
  const ws = workspaces.find((w) => w.id === wsId);
  if (!ws || !ws.missing) return null; // a workspace with no path at all gets NeedsPathBanner instead
  if (dismissedMissing.includes(`${ws.id}:${ws.path}`)) return null; // keyed by path too: fixed, then missing again, shows it again
  const hide = () => dismissMissing(ws);
  return (
    <div className="notify-banner warn" role="region" aria-label="Workspace folder">
      <Icon name="folder" size={18} />
      <span className="min-w-0 flex flex-1">
        <b className="truncate">{ws.name}</b><span className="shrink-0">'s folder was moved or deleted.</span>
      </span>
      <button className="btn primary small" onClick={() => void resolveMissingFolder(ws)}>Fix it…</button>
      <button className="btn small" onClick={hide}>Not now</button>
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
      <Icon name="warning" size={18} />
      <span className="min-w-0">
        {sync.message}
        {error && <span className="block text-danger">{error}</span>}
      </span>
      {sync.state === 'conflict' && <>
        <button className="btn small" disabled={busy} onClick={() => void keep('this')}>Keep this laptop's</button>
        <button className="btn small" disabled={busy} onClick={() => void keep('other')}>Keep {sync.otherMachine ?? 'the other'}'s</button>
      </>}
      {sync.state === 'offline' && <button className="btn small" disabled={busy} onClick={() => { setBusy(true); void api.syncNow().then((s) => useStore.setState({ sync: s })).finally(() => setBusy(false)); }}>Try again</button>}
    </div>
  );
}

export default function LaptopBanners() {
  return <><SyncBanner /><NeedsPathBanner /><MissingFolderBanner /></>;
}
