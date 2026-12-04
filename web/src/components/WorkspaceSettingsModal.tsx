import { useEffect, useRef, useState } from 'react';
import type { Worktree } from 'shared';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import { toSquareDataUrl } from '../image.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import Icon from './Icon.tsx';
import SettingsModal, { SettingsGroup } from './SettingsModal.tsx';
import MemoryEditor from './MemoryEditor.tsx';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import { chooseWorkspaceFolder } from './LaptopBanners.tsx';
import { ask, errText } from '../dialog.tsx';
import { confirmDeleteWorkspace, resolveMissingFolder } from '../menus.ts';

type Section = 'general' | 'folder' | 'worktrees' | 'memory';
/** Each action's error shows under its own control. */
type Spot = 'logo' | 'name' | 'delete' | 'folder' | 'worktrees' | 'legacy';

/** A workspace's settings: its logo and name (and deleting it), its folder on this laptop, its worktrees and its Team memory. */
export default function WorkspaceSettingsModal() {
  const { closePanel, workspaces, selectedWorkspaceId, renameWorkspace, setWorkspaceLogo, deleteWorkspace, legacyWorktrees, conversations, loadWorkspaces } = useStore();
  // The workspace it was opened for: picking another one in a second window must not swap it under unsaved edits.
  const [wsId] = useState(selectedWorkspaceId);
  const ws = workspaces.find((w) => w.id === wsId);
  const [section, setSection] = useState<Section>('general');
  // What was typed; null follows the workspace's own name, also when it's renamed elsewhere.
  const [typed, setTyped] = useState<string | null>(null);
  const [nameSaved, setNameSaved] = useState(false);
  const [memoryDirty, setMemoryDirty] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [worktrees, setWorktrees] = useState<Worktree[] | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Spot, string>>>({});
  const file = useRef<HTMLInputElement>(null);
  const channels = conversations.filter((c) => c.kind === 'group' && c.workspaceId === ws?.id);

  const setError = (spot: Spot, message?: string) => setErrors((e) => ({ ...e, [spot]: message }));
  /** Runs an action, showing what went wrong at its own spot. */
  const run = async (spot: Spot, action: () => Promise<unknown>) => {
    setError(spot);
    try { await action(); return true; } catch (e) { setError(spot, errText(e)); return false; }
  };
  const loadWorktrees = () => run('worktrees', async () => { if (wsId) setWorktrees(await api.worktrees(wsId)); });
  useEffect(() => { void loadWorktrees(); }, [wsId]); // eslint-disable-line react-hooks/exhaustive-deps
  // The folder may have been moved, deleted or put back since the list was loaded.
  useEffect(() => { void loadWorkspaces().catch(() => { /* keeps what's shown */ }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ws) return null;

  const name = typed ?? ws.name;
  const newName = name.trim();
  const save = async () => {
    if (!newName || newName === ws.name) return;
    if (await run('name', () => renameWorkspace(ws.id, newName))) { setTyped(null); setNameSaved(true); }
  };
  const pickLogo = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) { setError('logo', 'Pick an image file (PNG, JPEG, WebP or GIF).'); return; }
    let dataUrl: string;
    try { dataUrl = await toSquareDataUrl(f); } catch { setError('logo', 'That image could not be read. Try a PNG or JPEG.'); return; }
    await run('logo', () => setWorkspaceLogo(ws.id, dataUrl));
  };
  const chooseFolder = async () => {
    setChoosing(true);
    const ok = await run('folder', () => chooseWorkspaceFolder(ws));
    setChoosing(false);
    if (ok) await loadWorktrees();
  };
  /** The same prompt as the banner: choose the new location or remove the workspace. */
  const fixFolder = async () => {
    setChoosing(true);
    await run('folder', () => resolveMissingFolder(ws));
    setChoosing(false);
    if (!useStore.getState().workspaces.some((w) => w.id === ws.id)) closePanel(); // it was removed
    else await loadWorktrees();
  };
  const removeWt = async (branch: string) => {
    if (!(await ask({ title: 'Remove the worktree?', danger: true, confirmLabel: 'Remove worktree', body: `The worktree for ${branch} is removed and uncommitted changes in it are lost. The branch itself is kept.` }))) return;
    if (await run('worktrees', () => api.removeWorktree(ws.id, branch))) await loadWorktrees();
  };
  const removeLegacy = async (path: string) => {
    if (!(await ask({ title: 'Remove this old worktree?', danger: true, confirmLabel: 'Remove worktree', body: `${path} is removed and uncommitted changes in it are lost. Its branch is kept.` }))) return;
    await run('legacy', async () => { await api.removeLegacyWorktree(path); await loadWorkspaces(); });
  };
  const remove = async () => {
    const what = channels.length ? ` and its ${channels.length} channel${channels.length === 1 ? '' : 's'} (with history)` : '';
    if (!(await confirmDeleteWorkspace(ws, what))) return;
    if (await run('delete', () => deleteWorkspace(ws.id))) closePanel();
  };

  const general = (
    <>
      <SettingsGroup label="Logo" help="Shown at the top of the rail and on Home. Images are cropped to a square." error={errors.logo}>
        <div className="flex items-center gap-4">
          <WorkspaceAvatar ws={ws} size={64} />
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
          <div className="flex gap-2">
            <button className="btn" onClick={() => file.current?.click()}>Upload logo</button>
            {ws.logo && <button className="btn" onClick={() => void run('logo', () => setWorkspaceLogo(ws.id, null))}>Remove logo</button>}
          </div>
        </div>
      </SettingsGroup>
      <SettingsGroup label="Name" error={errors.name}>
        <form className="settings-name" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input className="field" value={name} onChange={(e) => { setTyped(e.target.value === ws.name ? null : e.target.value); setNameSaved(false); }} aria-label="Workspace name" />
          <button className="btn primary" disabled={!newName || newName === ws.name}>Save name</button>
          <span className="text-xs text-ink-muted" role="status">{nameSaved ? 'Saved' : ''}</span>
        </form>
      </SettingsGroup>
      <SettingsGroup label="Delete workspace" error={errors.delete}
        help="Deletes the workspace, its channels and their history. Your project folder and its branches stay on disk.">
        <button className="btn danger" onClick={() => void remove()}>Delete workspace</button>
      </SettingsGroup>
    </>
  );

  const folder = (
    <>
      <SettingsGroup label="Location" help="The project folder on this laptop. Each laptop keeps its own location." error={errors.folder}>
        {ws.path === null ? (
          <div className="empty">
            <div className="min-w-0 flex-1">
              <div className="empty-title">Folder not set on this laptop</div>
              <div className="empty-text">Agents can't work in {ws.name} until you choose its folder.</div>
            </div>
            <button className="btn primary" disabled={choosing} onClick={() => void chooseFolder()}>{choosing ? 'Choosing…' : 'Choose folder…'}</button>
          </div>
        ) : (
          <div className="settings-row boxed">
            <Icon name="folder" size={18} className="shrink-0 text-ink-muted" />
            <span className="min-w-0 flex-1 font-mono text-xs break-all">{ws.path}</span>
            <button className="btn small" disabled={choosing} onClick={() => void chooseFolder()}>{choosing ? 'Choosing…' : 'Change…'}</button>
          </div>
        )}
        {ws.missing && (
          <div className="empty mt-3">
            <div className="min-w-0 flex-1">
              <div className="empty-title">This folder was moved or deleted</div>
              <div className="empty-text">Agents can't work in {ws.name} until you choose where it is now, or remove the workspace.</div>
            </div>
            <button className="btn primary" disabled={choosing} onClick={() => void fixFolder()}>Fix it…</button>
          </div>
        )}
      </SettingsGroup>
      {ws.path !== null && !ws.missing && (
        <SettingsGroup label="Git" help={ws.isGit
          ? 'Agents work in their own worktrees and never on the default branch.'
          : 'Not a git repo: agents work directly in the folder.'}>
          {ws.isGit && (
            <div className="flex items-center gap-2 min-w-0 text-ui">
              <span className="shrink-0">Your checkout is on</span>
              {ws.branch ? <span className="pill framed" data-tip={ws.branch}><Icon name="branch" size={13} className="shrink-0" /><span className="truncate">{ws.branch}</span></span> : <b>a detached HEAD</b>}
            </div>
          )}
        </SettingsGroup>
      )}
    </>
  );

  const worktreeList = (
    <>
      <SettingsGroup label="Worktrees" help="A copy of the project per branch, shared by every agent working on it. Removing one keeps its branch." error={worktrees && errors.worktrees}>
        {worktrees === null && (errors.worktrees ? (
          <div className="flex items-center gap-2 text-ui text-danger" role="alert">
            <span className="min-w-0 break-words">Couldn't load the worktrees: {errors.worktrees}</span>
            <button className="btn small shrink-0" onClick={() => void loadWorktrees()}>Retry</button>
          </div>
        ) : (
          <SkelBox label="Loading worktrees…">
            <div className="settings-list" aria-hidden>
              {[0, 1, 2].map((i) => <div key={i} className="settings-row"><div className="flex-1 space-y-2"><Skeleton h={12} w={110 + i * 20} /><Skeleton h={11} w="60%" /></div><Skeleton h={28} w={66} shape="md" /></div>)}
            </div>
          </SkelBox>
        ))}
        {worktrees?.length === 0 && (
          <div className="empty col">
            <div className="empty-title">No worktrees</div>
            <div className="empty-text">{ws.path === null ? "Choose the workspace's folder first."
              : ws.missing ? 'The folder was moved or deleted. Fix it under Folder first.'
              : ws.isGit ? 'One is created per branch the first time an agent replies there.'
              : 'This folder is not a git repo, so agents work directly in it.'}</div>
          </div>
        )}
        {!!worktrees?.length && (
          <ul className="settings-list">
            {worktrees.map((w) => (
              <li key={w.branch} className="settings-row">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="truncate font-mono text-ui font-bold" data-tip={w.branch}>{w.branch}</span>
                    {!w.exists && <span className="pill square shrink-0">Folder missing</span>}
                  </div>
                  <div className="mt-1 break-all font-mono text-xs text-ink-muted">{w.path}</div>
                  {!w.exists && <div className="mt-1 text-xs text-ink-muted">It's recreated on the next turn.</div>}
                </div>
                <button className="btn small" aria-label={`Remove the worktree for ${w.branch}`} onClick={() => void removeWt(w.branch)}>Remove</button>
              </li>
            ))}
          </ul>
        )}
      </SettingsGroup>
      {(legacyWorktrees.length > 0 || errors.legacy) && (
        <SettingsGroup label="Old per-agent worktrees" error={errors.legacy}
          help="From before workspaces, still on disk and no longer used. Removing one deletes its folder, including uncommitted work; its branch is kept.">
          <ul className="settings-list">
            {legacyWorktrees.map((p) => (
              <li key={p} className="settings-row">
                <span className="min-w-0 flex-1 break-all font-mono text-xs text-ink-muted">{p}</span>
                <button className="btn small" aria-label={`Remove ${p}`} onClick={() => void removeLegacy(p)}>Remove</button>
              </li>
            ))}
          </ul>
        </SettingsGroup>
      )}
    </>
  );

  const memory = (
    <SettingsGroup label="Team memory" help="Project facts and decisions every agent in this workspace should know. Agents get TEAM.md at the start of a session, and read and update the topic files as needed (a note shows in the chat when they do).">
      <MemoryEditor base={`/api/workspaces/${ws.id}/team`} indexName="TEAM.md" folder="topics" fill active={section === 'memory'} onDirty={setMemoryDirty} />
    </SettingsGroup>
  );

  return (
    <SettingsModal<Section> title={`${ws.name} settings`} lead={<WorkspaceAvatar ws={ws} size={32} />} section={section} onSection={setSection} onClose={closePanel} sections={[
      { id: 'general', label: 'General', icon: 'sliders', unsaved: typed !== null && newName !== ws.name, content: general },
      { id: 'folder', label: 'Folder', icon: 'folder', content: folder },
      { id: 'worktrees', label: 'Worktrees', icon: 'branch', count: worktrees ? worktrees.length + legacyWorktrees.length : undefined, content: worktreeList },
      { id: 'memory', label: 'Team memory', icon: 'file-text', unsaved: memoryDirty, fill: true, content: memory },
    ]} />
  );
}
