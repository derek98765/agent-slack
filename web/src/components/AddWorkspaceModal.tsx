import { Button, TextField } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import { api, type DirListing } from '../api.ts';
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
  const selectedFolder = projectPanel?.selectedFolder;
  const [path, setPath] = useState(selectedFolder?.path ?? '');
  const [info, setInfo] = useState<DirListing | null>(selectedFolder?.info ?? null);
  const [name, setName] = useState(() => basename(selectedFolder?.path ?? ''));
  const [nameTouched, setNameTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [location, setLocation] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [created, setCreated] = useState<{ name: string; id: string } | null>(null);
  const projectName = name.trim();
  const validName = projectName && !/[/\\]/.test(projectName) && projectName !== '.' && projectName !== '..';
  const existing = !newFolder && dmId ? workspaces.find((ws) => ws.path === path) : undefined;

  useEffect(() => {
    if (!newFolder) return;
    let active = true;
    api.projectLocation().then(({ path: defaultLocation }) => { if (active) setLocation((current) => current ?? defaultLocation); }, () => {});
    return () => { active = false; };
  }, [newFolder]);

  const onFolder = (p: string, i: DirListing | null) => {
    setPath(p); setInfo(i);
    if (!nameTouched) setName(basename(p));
  };
  const changeLocation = async () => {
    setChoosing(true); setError(null);
    try {
      const { path: picked } = await api.pickFolder('Choose where new projects are created');
      if (!picked) return;
      const { path: savedLocation } = await api.setProjectLocation(picked);
      if (savedLocation !== location) setCreated(null);
      setLocation(savedLocation);
    }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setChoosing(false); }
  };
  const submit = async () => {
    setSaving(true); setError(null);
    try {
      const ws = existing ?? (newFolder && created?.name === projectName ? created : await addWorkspace({
        path: newFolder ? undefined : path, name: projectName || undefined, newFolder: mode ? newFolder : undefined,
      }));
      if (newFolder) setCreated({ name: projectName, id: ws.id });
      if (dmId) await moveDm(dmId, ws.id);
      closePanel();
    }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  const title = newFolder || !dmId ? 'Create a project' : 'Choose a project folder';
  return (
    <Modal label={title} onClose={closePanel} busy={saving} className="w-[540px]">
        <ModalHead title={title} onClose={closePanel} className="px-5 pt-5 pb-1" />
        <div className="modal-body px-5 pb-5 space-y-4">
          {newFolder ? (
            <p className="wrap-anywhere text-ui text-ink-muted">
              {location ? <>Your project folder will be created in <b>{location}</b>.</> : 'Your project folder will be created in your default project location.'}
              <Button type="button" appearance="underlined" className="ml-2 inline text-ui" disabled={saving || choosing} onClick={() => void changeLocation()}>Change</Button>
            </p>
          ) : <p className="text-ui text-ink-muted">A project uses a folder on this Mac. It can be a Git repository. Its channels and their agents work inside it.</p>}
          {!newFolder && <FolderPicker value={path} info={info} onChange={onFolder} prompt="Choose the project folder" />}
          {existing ? <p className="text-ui">Use this folder’s existing project, <b>{existing.name}</b>.</p> : <label className="block text-ui font-black">Name
            <TextField className="mt-1" value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} placeholder={basename(path) || 'Project name'} aria-label="Project name" />
          </label>}
          {newFolder && projectName && !validName && <p className="text-xs text-danger">Enter a name that can be used for a folder.</p>}
          {error && <div className="text-xs text-danger" role="alert">{error}</div>}
          <div className="flex gap-2 justify-end">
            <Button disabled={saving} onClick={closePanel}>Cancel</Button>
            <Button appearance="primary" disabled={saving || choosing || (newFolder ? !validName : !path.startsWith('/'))} onClick={() => void submit()}>{existing ? 'Use project' : mode === 'existing' ? 'Add project' : 'Create project'}</Button>
          </div>
        </div>
    </Modal>
  );
}
