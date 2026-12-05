import { Button, TextField } from './ui/Controls.tsx';
import { useState } from 'react';
import type { DirListing } from '../api.ts';
import { useStore } from '../store.ts';
import FolderPicker from './FolderPicker.tsx';
import Modal, { ModalHead } from './Modal.tsx';

const basename = (p: string) => p.replace(/\/+$/, '').split('/').pop() ?? '';

export default function AddWorkspaceModal() {
  const { closePanel, addWorkspace, moveDm, panel } = useStore();
  // Opened from a DM's project chip (Add project…): the DM moves into the new project.
  const dmId = panel?.kind === 'addWorkspace' ? panel.moveDm : undefined;
  const [path, setPath] = useState('');
  const [info, setInfo] = useState<DirListing | null>(null);
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const onFolder = (p: string, i: DirListing | null) => {
    setPath(p); setInfo(i);
    if (!nameTouched) setName(basename(p));
  };
  const submit = async () => {
    setSaving(true); setError(null);
    try {
      const ws = await addWorkspace({ path: path.trim(), name: name.trim() || undefined });
      if (dmId) await moveDm(dmId, ws.id);
      closePanel();
    }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <Modal label="Create a project" onClose={closePanel} busy={saving} className="w-[600px]">
        <ModalHead title="Create a project" onClose={closePanel} className="px-5 pt-5 pb-1" />
        <div className="modal-body px-5 pb-5 space-y-4">
          <div>
            <p className="text-ui text-ink-muted">A project uses a folder on this Mac. It can be a Git repository. Its channels and their agents work inside it.</p>
          </div>
          <FolderPicker value={path} info={info} onChange={onFolder} prompt="Choose the project folder" />
          <label className="block text-ui font-black">Name
            <TextField className="mt-1" value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} placeholder={basename(path) || 'Project name'} aria-label="Project name" />
          </label>
          {error && <div className="text-xs text-danger">{error}</div>}
          <div className="flex gap-2 justify-end">
            <Button onClick={closePanel}>Cancel</Button>
            <Button appearance="primary" disabled={saving || !path.trim().startsWith('/')} onClick={() => void submit()}>Create project</Button>
          </div>
        </div>
    </Modal>
  );
}
