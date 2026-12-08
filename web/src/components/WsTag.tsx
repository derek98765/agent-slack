import { useStore } from '../store.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

/** Which project something belongs to: its 16px logo and name (`.ws-tag`). Nothing for a DM, which isn't in one.
 *  The Tasks page's cards and rows, a reply's name and the Usage section's channels use it. */
export default function WsTag({ id, lead, className = '' }: { id: string | null | undefined; /** Text follows it on the same line. */ lead?: boolean; className?: string }) {
  const ws = useStore((s) => s.workspaces.find((w) => w.id === id));
  return ws ? <span className={`ws-tag ${lead ? 'lead' : ''} ${className}`}><WorkspaceAvatar ws={ws} size={14} /><span className="truncate">{ws.name}</span></span> : null;
}
