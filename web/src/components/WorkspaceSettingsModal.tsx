import { useEffect, useRef, useState } from 'react';
import type { Worktree } from 'shared';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import { toSquareDataUrl } from '../image.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import Icon from './Icon.tsx';
import Modal from './Modal.tsx';
import MemoryEditor from './MemoryEditor.tsx';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import { chooseWorkspaceFolder } from './LaptopBanners.tsx';
import { ask } from '../dialog.tsx';
import { confirmDeleteWorkspace } from '../menus.ts';

/** Rename, see and remove the workspace's worktrees, delete the workspace. */
export default function WorkspaceSettingsModal() {
  const { closePanel, workspaces, selectedWorkspaceId, renameWorkspace, setWorkspaceLogo, deleteWorkspace, legacyWorktrees, conversations, loadWorkspaces } = useStore();
  const ws = workspaces.find((w) => w.id === selectedWorkspaceId);
  const [name, setName] = useState(ws?.name ?? '');
  const [worktrees, setWorktrees] = useState<Worktree[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const channels = conversations.filter((c) => c.kind === 'group' && c.workspaceId === ws?.id);

  const loadWorktrees = () => { if (ws) api.worktrees(ws.id).then(setWorktrees).catch((e) => setError(String(e))); };
  useEffect(loadWorktrees, [ws?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ws) return null;

  const save = async () => {
    setError(null); setStatus('');
    try { await renameWorkspace(ws.id, name.trim()); setStatus('Saved'); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const changeLogo = async (dataUrl: string | null) => {
    setError(null);
    try { await setWorkspaceLogo(ws.id, dataUrl); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const pickLogo = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) { setError('Pick an image file (PNG, JPEG, WebP or GIF).'); return; }
    try { await changeLogo(await toSquareDataUrl(f)); } catch { setError('That image could not be read. Try a PNG or JPEG.'); }
  };
  const removeWt = async (branch: string) => {
    if (!(await ask({ title: 'Remove the worktree?', danger: true, confirmLabel: 'Remove worktree', body: `The worktree for ${branch} is removed and uncommitted changes in it are lost. The branch itself is kept.` }))) return;
    try { await api.removeWorktree(ws.id, branch); loadWorktrees(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const removeLegacy = async (path: string) => {
    if (!(await ask({ title: 'Remove this old worktree?', danger: true, confirmLabel: 'Remove worktree', body: `${path} is removed and uncommitted changes in it are lost. Its branch is kept.` }))) return;
    try { await api.removeLegacyWorktree(path); await loadWorkspaces(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const remove = async () => {
    const what = channels.length ? ` and its ${channels.length} channel${channels.length === 1 ? '' : 's'} (with history)` : '';
    if (!(await confirmDeleteWorkspace(ws, what))) return;
    try { await deleteWorkspace(ws.id); closePanel(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <Modal label={`${ws.name} settings`} onClose={closePanel} className="w-[680px]">
        <div className="modal-body p-5 space-y-4">
          <div className="flex items-center gap-3">
            <WorkspaceAvatar ws={ws} size={56} />
            <div className="min-w-0">
              <h2 className="font-black text-title leading-tight">{ws.name}</h2>
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-ui truncate font-mono text-ink-muted">{ws.path ?? 'Folder not set on this laptop'}</span>
                <button className="btn small shrink-0" onClick={() => { setError(null); chooseWorkspaceFolder(ws).then(loadWorktrees, (e) => setError(e instanceof Error ? e.message : String(e))); }}>
                  {ws.path === null ? 'Choose folder…' : 'Change…'}
                </button>
              </div>
            </div>
          </div>
          <div className="text-ui text-ink-muted">
            {ws.isGit ? <>Git repo, your checkout is on <b>{ws.branch ?? 'a detached HEAD'}</b>. Agents work in worktrees below and never on the default branch.</> : <>Not a git repo: agents work directly in the folder.</>}
          </div>
          <div className="flex items-center gap-2">
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
            <button className="btn" onClick={() => file.current?.click()}>Upload logo</button>
            {ws.logo && <button className="btn" onClick={() => void changeLogo(null)}>Remove logo</button>}
            <span className="text-xs text-ink-muted">Cropped to a square.</span>
          </div>
          <label className="block text-ui font-black">Name
            <div className="flex gap-2 mt-1">
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} aria-label="Workspace name" />
              <button className="btn" onClick={() => void save()} disabled={!name.trim() || name.trim() === ws.name}>Save</button>
            </div>
          </label>
          <div>
            <div className="text-ui font-black mb-1">Worktrees</div>
            {worktrees === null && (
              <SkelBox label="Loading…" className="space-y-2">
                {[0, 1, 2].map((i) => <div key={i} className="flex items-center gap-3" aria-hidden><Skeleton h={12} w={110 + i * 20} /><Skeleton h={11} w="40%" className="ml-auto" /><Skeleton h={26} w={66} shape="md" /></div>)}
              </SkelBox>
            )}
            {worktrees?.length === 0 && <div className="text-ui text-ink-muted">None yet. One is created per branch the first time an agent replies there.</div>}
            <ul className="space-y-1">
              {worktrees?.map((w) => (
                <li key={w.branch} className="flex items-center gap-2 text-ui">
                  <span className="font-mono">{w.branch}</span>
                  {!w.exists && <span className="text-2xs px-1.5 rounded-sm text-ink-muted bg-surface-muted">folder missing, recreated on next turn</span>}
                  <span className="truncate ml-auto font-mono text-xs text-ink-muted" title={w.path}>{w.path}</span>
                  <button className="btn" style={{ height: 26, padding: '0 8px' }} onClick={() => void removeWt(w.branch)}>Remove</button>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="text-ui font-black mb-1">Team memory</div>
            <MemoryEditor key={ws.id} base={`/api/workspaces/${ws.id}/team`} indexName="TEAM.md" folder="topics"
              intro="Project facts and decisions every agent in this workspace should know. TEAM.md is the index every agent gets at the start of a session; agents read the topic files when needed and update them (a note shows in the chat when they do)." />
          </div>
          {legacyWorktrees.length > 0 && (
            <div>
              <div className="text-xs mb-1 text-ink-muted">
                Old per-agent worktrees from before workspaces are still on disk and no longer used. Removing one deletes its folder, including uncommitted work; its branch is kept.
              </div>
              <ul className="space-y-1">
                {legacyWorktrees.map((p) => (
                  <li key={p} className="flex items-center gap-2 text-xs">
                    <span className="truncate font-mono text-ink-muted" title={p}>{p}</span>
                    <button className="btn ml-auto shrink-0" style={{ height: 26, padding: '0 8px' }} onClick={() => void removeLegacy(p)}>Remove</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {error && <div className="text-xs text-danger">{error}</div>}
          <div className="flex gap-2 justify-end items-center">
            <span className="text-xs mr-auto text-ink-muted">{status}</span>
            <button className="btn danger" onClick={() => void remove()}>Delete workspace</button>
            <button className="btn" onClick={closePanel}>Close</button>
          </div>
        </div>
        <button className="icon-btn absolute !mt-0 top-3 right-3" onClick={closePanel} aria-label="Close" title="Close"><Icon name="x" size={16} /></button>
    </Modal>
  );
}
