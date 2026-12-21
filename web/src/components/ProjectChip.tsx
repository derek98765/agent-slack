import type { ConversationWithMembers, RunTarget } from 'shared';
import { Button } from './ui/Controls.tsx';
import Icon from './Icon.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import { openMenuAbove } from '../menu.tsx';
import { projectMenu, refreshProjects } from '../dmProject.ts';
import { useStore } from '../store.ts';
import { shortenPath as shorten } from '../format.ts';

/** Where a DM's agent works, in the chip's tooltip. */
function whereTip(target: RunTarget | undefined, name: string | null): string {
  if (!target) return 'Change the project';
  if (target.warning) return target.warning;
  if (target.mode === 'scratch') return `No project: an empty scratch folder\n${shorten(target.cwd)}`;
  if (target.mode === 'worktree') return `${target.branch} in ${name}'s own worktree\n${shorten(target.cwd)}`;
  return shorten(target.cwd);
}

/** The DM's project, above its message box (stage 47): "in agent-slack ▾", or "No project". A click opens the projects
 *  to move it to, No project and Add project…. The project is settled before each turn: a reply already running
 *  finishes where it started. */
export default function ProjectChip({ conv }: { conv: ConversationWithMembers }) {
  const ws = useStore((s) => s.workspaces.find((w) => w.id === conv.workspaceId));
  const target = useStore((s) => s.targets[conv.id]);
  const needs = !!ws && (ws.missing || ws.path === null);
  const label = ws ? `in ${ws.name}` : 'No project';
  return (
    <div className="project-chip-row">
      <Button appearance="plain" className={`pill framed link project-chip ${needs ? 'warn' : ''}`} aria-haspopup="menu"
        aria-label={`Project: ${ws?.name ?? 'No project'}. Change it`} data-tip={whereTip(target, ws?.name ?? null)}
        onClick={(e) => { const el = e.currentTarget; void refreshProjects().then(() => openMenuAbove(el, projectMenu(conv), { projectPicker: true })); }}>
        {ws ? <WorkspaceAvatar ws={ws} size={14} /> : <Icon name="folder" size={13} />}
        <span className="truncate">{label}</span>
        {needs && <Icon name="warning" size={13} />}
        <Icon name="chevron-down" size={13} />
      </Button>
    </div>
  );
}
