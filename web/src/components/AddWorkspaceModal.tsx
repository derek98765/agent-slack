import { Button, TextField } from './ui/Controls.tsx';
import { useState } from 'react';
import type { DirListing } from '../api.ts';
import { useStore } from '../store.ts';
import FolderPicker from './FolderPicker.tsx';
import Modal, { ModalHead } from './Modal.tsx';

const basename = (p: string) => p.replace(/\/+$/, '').split('/').pop() ?? '';

export default function AddWorkspaceModal() {
  const { closePanel, addWorkspace, moveDm, panel, workspaces } = useStore();
  const projectPanel = panel?.kind === 'addWorkspace' ? panel : null;
  const dmId = projectPanel?.moveDm;
  const mode = projectPanel?.projectMode;
  const newFolder = mode === 'new';
  const [path, setPath] = useState('');
  const [info, setInfo] = useState<DirListing | null>(null);
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ path: string; id: string } | null>(null);
  const projectName = name.trim();
  const validName = projectName && !/[/\\]/.test(projectName) && projectName !== '.' && projectName !== '..';
  const projectPath = newFolder ? `${path.replace(/\/+$/, '')}/${projectName}` : path;
  const existing = !newFolder && dmId ? workspaces.find((ws) => ws.path === projectPath) : undefined;

  const onFolder = (p: string, i: DirListing | null) => {
    setPath(p); setInfo(i);
    if (!newFolder && !nameTouched) setName(basename(p));
  };
  const submit = async () => {
    setSaving(true); setError(null);
    try {
      const ws = existing ?? (created?.path === projectPath ? created : await addWorkspace({
        path: projectPath, name: projectName || undefined, newFolder: mode ? newFolder : undefined,
      }));
      if (newFolder) setCreated({ path: projectPath, id: ws.id });
      if (dmId) await moveDm(dmId, ws.id);
      closePanel();
    }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  const title = newFolder || !dmId ? 'Create a project' : 'Choose a project folder';
  return (
    <Modal label={title} onClose={closePanel} busy={saving} className="w-[600px]">
        <ModalHead title={title} onClose={closePanel} className="px-5 pt-5 pb-1" />
        <div className="modal-body px-5 pb-5 space-y-4">
          <div>
            <p className="text-ui text-ink-muted">{newFolder ? 'Choose where to create the project folder.' : 'A project uses a folder on this Mac. It can be a Git repository. Its channels and their agents work inside it.'}</p>
          </div>
          <FolderPicker value={path} info={newFolder ? null : info} onChange={onFolder} prompt={newFolder ? 'Choose where to create the project folder' : 'Choose the project folder'} />
          {existing ? <p className="text-ui">Use this folder’s existing project, <b>{existing.name}</b>.</p> : <label className="block text-ui font-black">Name
            <TextField className="mt-1" value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} placeholder={newFolder ? 'Project name' : basename(path) || 'Project name'} aria-label="Project name" />
          </label>}
          {newFolder && projectName && !validName && <p className="text-xs text-danger">Enter a name that can be used for a folder.</p>}
          {error && <div className="text-xs text-danger">{error}</div>}
          <div className="flex gap-2 justify-end">
            <Button onClick={closePanel}>Cancel</Button>
            <Button appearance="primary" disabled={saving || !path.startsWith('/') || (newFolder && !validName)} onClick={() => void submit()}>{existing ? 'Use project' : mode === 'existing' ? 'Add project' : 'Create project'}</Button>
          </div>
        </div>
    </Modal>
  );
}
