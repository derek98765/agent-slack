import type { Workspace } from 'shared';

/** The workspace's logo image, or a colored square with its initial. */
export default function WorkspaceAvatar({ ws, size = 22 }: { ws: Pick<Workspace, 'name' | 'color'> & Partial<Pick<Workspace, 'id' | 'logo'>>; size?: number }) {
  if (ws.logo && ws.id) {
    return <img src={`/api/workspaces/${ws.id}/logo?v=${encodeURIComponent(ws.logo)}`} alt="" className="rounded-sm object-cover shrink-0" style={{ width: size, height: size }} aria-hidden />;
  }
  return (
    <span className="rounded-sm grid place-items-center font-black text-white shrink-0" style={{ width: size, height: size, background: ws.color, fontSize: size * 0.55 }} aria-hidden>
      {ws.name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
