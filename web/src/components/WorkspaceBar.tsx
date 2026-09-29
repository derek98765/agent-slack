import { useStore } from '../store.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import { Skeleton } from './Skeleton.tsx';
import { openMenuAt } from '../menu.tsx';
import { workspaceMenu } from '../menus.ts';
import { errText, tell } from '../dialog.tsx';

/** The far-left strip, like Slack's old workspace switcher: every workspace's logo stacked, one click to switch. */
export default function WorkspaceBar() {
  const { workspaces, selectedWorkspaceId, selectWorkspace, openPanel, leaveEditor, loaded } = useStore();
  const pick = async (id: string) => {
    if (id === selectedWorkspaceId) return;
    try { await selectWorkspace(id); } catch (e) { void tell(errText(e)); }
  };
  return (
    <nav className="ws-bar" aria-label="Workspaces" aria-busy={!loaded && !workspaces.length}>
      {!loaded && !workspaces.length && [0, 1].map((i) => <span key={i} className="ws-bar-item"><Skeleton dark w={42} h={42} shape="md" /></span>)}
      {workspaces.map((w) => (
        <button key={w.id} className={`ws-bar-item ${w.id === selectedWorkspaceId ? 'active' : ''}`} onClick={() => leaveEditor(() => void pick(w.id))} onContextMenu={(e) => openMenuAt(e, workspaceMenu(w))}
          title={`${w.name}\n${w.path ?? 'Folder not set on this laptop'}`} aria-label={w.name} aria-current={w.id === selectedWorkspaceId ? 'true' : undefined}>
          <WorkspaceAvatar ws={w} size={42} />
        </button>
      ))}
      <button className="ws-bar-item ws-bar-add" onClick={() => openPanel({ kind: 'addWorkspace' })} title="Add workspace" aria-label="Add workspace">+</button>
    </nav>
  );
}
