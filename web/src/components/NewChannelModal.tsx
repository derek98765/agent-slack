import { Button, Card, IconButton, Pill, TextField } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import { MAIN_CHANNEL_TITLE, type Agent } from 'shared';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import Select from './Select.tsx';
import { projectToStart, rememberProject } from '../lastProject.ts';
import { isFolderName } from '../validate.ts';
import { AgentAvatar } from './Avatar.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import Icon from './Icon.tsx';
import { SkelAvatarRow } from './Skeleton.tsx';


/** The Project select's value for a project that isn't made yet: it is created with the channel, from just a name. */
const NEW_PROJECT = '+new';

/** A new channel, laid out like the Details modal: a grey body with a white card per section (Channel, Agents) and a
 *  footer that stays put while the body scrolls. Every channel belongs to a project (stage 56): one you have, or a new
 *  one made from its name. The Manager can open a separate branch channel for project work.
 *  Agents are picked like the Members modal's search results: each row has `+ Add`, which turns into a
 *  pressed `✓ Added` (click again to take it out). The admin is always in, as orchestrator, and isn't in the list. */
export default function NewChannelModal() {
  const { closePanel, createChannel, addWorkspace, workspaces } = useStore();
  // The project whose + or ⋯ opened it, else the last one a channel was made in; a new one when there is none yet.
  const [wsId, setWsId] = useState(() => {
    const s = useStore.getState();
    return projectToStart(s.workspaces, s.panel?.kind === 'newChannel' ? s.panel.workspaceId : undefined) ?? NEW_PROJECT;
  });
  const ws = workspaces.find((w) => w.id === wsId);
  const newProject = wsId === NEW_PROJECT;
  const [projectName, setProjectName] = useState('');
  const [location, setLocation] = useState<string | null>(null);
  useEffect(() => {
    if (!newProject) return;
    let active = true;
    api.projectLocation().then(({ path }) => { if (active) setLocation(path); }, () => { /* the hint names no folder */ });
    return () => { active = false; };
  }, [newProject]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [ready, setReady] = useState(false);
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [admin, setAdmin] = useState<Agent | null>(null);
  useEffect(() => {
    api.agents().then((all) => { setAgents(all.filter((a) => !a.admin)); setAdmin(all.find((a) => a.admin) ?? null); setReady(true); })
      .catch((e) => { setReady(true); setError(String(e)); });
  }, []);

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const q = query.trim().toLowerCase();
  const shown = q ? agents.filter((a) => a.name.toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q)) : agents;
  const need = !ws && !newProject ? 'Choose a project'
    : newProject && !projectName.trim() ? 'Name the project'
    : newProject && !isFolderName(projectName) ? 'Enter a project name that can be used for a folder'
    : !title.trim() ? 'Name the channel'
    // Checked here too, so a new project isn't made for a channel the server then refuses.
    : title.trim().replace(/^#/, '').toLowerCase() === MAIN_CHANNEL_TITLE ? 'Every project already has #general: pick another name' : null;
  const submit = async () => {
    if (need || saving) return;
    setSaving(true); setError(null);
    try {
      let id = ws?.id;
      if (!id) {
        id = (await addWorkspace({ name: projectName.trim(), newFolder: true })).id;
        setWsId(id); // made now: if the channel fails, trying again uses it
      }
      await createChannel(id, title.trim(), [...picked], null, 'discuss');
      rememberProject(id);
      closePanel();
    }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <Modal label="Create a channel" onClose={closePanel} busy={saving} className="w-[576px] h-[min(90vh,738px)]">
      <ModalHead title="Create a channel" onClose={closePanel} className="px-6 pt-6 pb-5 border-b border-line" />
      <form className="flex-1 min-h-0 flex flex-col" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="flex-1 min-h-0 overflow-y-auto details-body">
          <div className="details-stack">
            <Card appearance="details" as="section">
              <div className="details-card-title">Channel</div>
              <div className="details-field">
                <span className="details-label">Project</span>
                <Select aria-label="Project" value={wsId} onChange={setWsId} placeholder="Choose a project"
                  options={[...workspaces.map((w) => ({ value: w.id, label: w.name })), { value: NEW_PROJECT, label: 'New project' }]} />
                {ws && <p className="hint new-channel-path" data-tip={ws.path ?? undefined}>{ws.path ?? 'Folder not set on this laptop'}</p>}
              </div>
              {newProject && (
                <label className="details-field">
                  <span className="details-label">Project name</span>
                  <TextField placeholder="e.g. Spring campaign" value={projectName} onChange={(e) => setProjectName(e.target.value)} aria-label="Project name" autoFocus spellCheck={false} />
                  <span className="hint wrap-anywhere">{location ? `Its folder is created in ${location}.` : 'Its folder is created in your default project location.'}</span>
                </label>
              )}
              <label className="details-field">
                <span className="details-label">Channel name</span>
                <span className="search-field form">
                  <Icon name="hash" size={14} />
                  <TextField appearance="inline" placeholder="e.g. launch" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Channel name" autoFocus={!newProject} spellCheck={false} />
                </span>
              </label>
              <p className="hint">Plan with the Manager here. When the work is ready, the Manager opens a separate work channel.</p>
            </Card>

            <Card appearance="details" as="section" aria-label="Agents">
              <div className="details-card-title">
                <span>Agents</span>
                <Pill className={`${picked.size >= 1 ? 'accent' : ''}`}>{picked.size} added</Pill>
              </div>
              <label className="search-field mb-4">
                <Icon name="search" size={14} />
                <TextField appearance="inline" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search agents" aria-label="Search agents"
                  onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } }} />
                {query && <IconButton type="button" onClick={() => setQuery('')} aria-label="Clear search" data-tip="Clear search"><Icon name="x" size={13} /></IconButton>}
              </label>
              <ul className="space-y-4">
                {admin && !q && (
                  <li className="member-item">
                    <AgentAvatar agent={admin} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="font-black text-sm leading-tight flex items-center gap-2">
                        <span className="truncate">{admin.name}</span><Pill className="orchestrator">Manager</Pill>
                      </div>
                      <div className="text-xs truncate text-ink-muted">Joins every channel and hands your messages to the agents.</div>
                    </div>
                    <span className="btn small member-pick" aria-disabled="true" data-tip="The Manager is in every channel"><Icon name="check" size={13} />Always in</span>
                  </li>
                )}
                {shown.map((a) => {
                  const on = picked.has(a.id);
                  return (
                    <li key={a.id} className="member-item">
                      <AgentAvatar agent={a} size={36} />
                      <div className="min-w-0 flex-1">
                        <div className="font-black text-sm leading-tight truncate">{a.name}</div>
                        <div className="text-xs truncate text-ink-muted">{a.description || a.persona.split('\n')[0]}</div>
                      </div>
                      <Button compact type="button" className="member-pick" aria-pressed={on} onClick={() => toggle(a.id)}
                        aria-label={on ? `Remove ${a.name}` : `Add ${a.name}`} data-tip={on ? 'Click to remove' : undefined}>
                        <Icon name={on ? 'check' : 'plus'} size={13} />{on ? 'Added' : 'Add'}
                      </Button>
                    </li>
                  );
                })}
                {!ready && [0, 1, 2, 3].map((i) => <li key={i} aria-hidden><SkelAvatarRow size={36} lines={2} seed={i} /></li>)}
                {ready && q && shown.length === 0 && <li className="text-ui text-ink-muted">No agents match “{query.trim()}”.</li>}
              </ul>
            </Card>

          </div>
        </div>
        <div className="flex items-center gap-2 px-6 py-4 shrink-0 border-t border-line">
          {error
            ? <span className="text-ui mr-auto min-w-0 text-danger" role="alert">{error}</span>
            : <span className="text-ui mr-auto min-w-0 text-ink-muted">{need}</span>}
          <Button type="button" onClick={closePanel} disabled={saving}>Cancel</Button>
          <Button appearance="primary" type="submit" disabled={!!need || saving}>{saving ? 'Creating…' : 'Create channel'}</Button>
        </div>
      </form>
    </Modal>
  );
}
