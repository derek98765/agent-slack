import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, TextField } from './ui/Controls.tsx';
import { Checkbox } from './ui/Checkbox.tsx';
import type { Workspace } from 'shared';
import { toggleProject, useTasks } from '../tasks.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import Icon from './Icon.tsx';

const MAX_LOGOS = 5;

/** The Tasks page's project filter: "3 projects ⌄". It opens a panel with the total count, a search box, a Select all
 *  checkbox and one checkbox row per project. Ticking a row keeps the panel open. */
export default function ProjectFilter({ projects, shown }: { projects: Workspace[]; shown: Workspace[] }) {
  const { filter, setFilter } = useTasks();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrap = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const ids = projects.map((p) => p.id);
  const q = query.trim().toLowerCase();
  const matches = q ? projects.filter((p) => p.name.toLowerCase().includes(q)) : projects;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown, true); document.removeEventListener('keydown', onKey, true); };
  }, [open]);
  useLayoutEffect(() => { if (open) search.current?.focus(); else setQuery(''); }, [open]);

  const label = `${shown.length} ${shown.length === 1 ? 'project' : 'projects'}`;
  return (
    <div className="pf" ref={wrap}>
      <Button appearance="plain" type="button" className="task-filter" aria-haspopup="dialog" aria-expanded={open}
        aria-label={`Filter by project: ${label} shown`} onClick={() => setOpen((o) => !o)}>
        <span className="logo-stack" aria-hidden>
          {shown.slice(0, MAX_LOGOS).map((p, i) => (
            <span key={p.id} style={{ zIndex: MAX_LOGOS - i }}><WorkspaceAvatar ws={p} size={24} /></span>
          ))}
        </span>
        <span className="tabular-nums">{label}</span>
        <Icon name="chevron-down" size={14} className="pf-chevron" />
      </Button>
      {open && (
        <div className="pf-pop" role="dialog" aria-label="Filter by project">
          <div className="pf-count">{projects.length} {projects.length === 1 ? 'project' : 'projects'}</div>
          <div className="pf-search">
            <Icon name="search" size={14} className="pf-search-icon" />
            <TextField appearance="inline" ref={search} value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects" aria-label="Search projects" />
          </div>
          <label className="pf-row pf-all">
            <Checkbox checked={!filter} onChange={() => setFilter(null)} />
            <span>Select all</span>
          </label>
          <div className="pf-list">
            {matches.map((p) => (
              <label key={p.id} className="pf-row">
                <Checkbox checked={!filter || filter.includes(p.id)} onChange={() => setFilter(toggleProject(ids, filter, p.id))} />
                <WorkspaceAvatar ws={p} size={20} />
                <span className="pf-name">{p.name}</span>
              </label>
            ))}
            {!matches.length && <div className="pf-empty">No projects match “{query.trim()}”.</div>}
          </div>
        </div>
      )}
    </div>
  );
}
