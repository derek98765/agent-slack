import type { Workspace } from 'shared';

/** A colored square with the workspace's initial: the placeholder until image avatars arrive. */
export default function WorkspaceAvatar({ ws, size = 22 }: { ws: Pick<Workspace, 'name' | 'color'>; size?: number }) {
  return (
    <span className="rounded grid place-items-center font-black text-white shrink-0" style={{ width: size, height: size, background: ws.color, fontSize: size * 0.55 }} aria-hidden>
      {ws.name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
