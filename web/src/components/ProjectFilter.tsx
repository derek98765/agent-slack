import { Button } from './ui/Controls.tsx';
import type { Workspace } from 'shared';
import { openSelectMenu, type MenuSpec } from '../menu.tsx';
import { toggleProject, useTasks } from '../tasks.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

const MAX_LOGOS = 5;

/** The checkbox rows, rebuilt after each tick so the menu stays open and shows the new state. */
function rows(button: HTMLElement, projects: Workspace[]): MenuSpec {
  const { filter, setFilter } = useTasks.getState();
  const ids = projects.map((p) => p.id);
  const pick = (next: string[] | null) => { setFilter(next); openSelectMenu(button, rows(button, projects), true); };
  return [
    { label: 'All projects', checked: !filter, toggle: true, box: true, keepOpen: true, onSelect: () => pick(null) },
    'sep',
    ...projects.map((p) => ({
      label: p.name, media: <WorkspaceAvatar ws={p} size={22} />, checked: !filter || filter.includes(p.id),
      toggle: true, box: true, keepOpen: true, onSelect: () => pick(toggleProject(ids, filter, p.id)),
    })),
  ];
}

/** The Tasks page's project filter: the shown projects' logos in a stack, then how many there are. */
export default function ProjectFilter({ projects, shown }: { projects: Workspace[]; shown: Workspace[] }) {
  return (
    <Button appearance="plain" type="button" className="task-filter" aria-haspopup="menu"
      aria-label={`Filter by project: ${shown.length} of ${projects.length} shown`} data-tip="Filter by project"
      onClick={(e) => openSelectMenu(e.currentTarget, rows(e.currentTarget, projects), true)}>
      <span className="logo-stack" aria-hidden>
        {shown.slice(0, MAX_LOGOS).map((p, i) => (
          <span key={p.id} style={{ zIndex: MAX_LOGOS - i }}><WorkspaceAvatar ws={p} size={24} /></span>
        ))}
      </span>
      <span className="tabular-nums">{shown.length}</span>
    </Button>
  );
}
