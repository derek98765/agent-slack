import { Button, TextField } from './ui/Controls.tsx';
import { useState } from 'react';
import type { DirListing } from '../api.ts';
import { useStore } from '../store.ts';
import FolderPicker from './FolderPicker.tsx';
import Modal, { ModalHead } from './Modal.tsx';

const basename = (p: string) => p.replace(/\/+$/, '').split('/').pop() ?? '';

export default function AddWorkspaceModal() {
  const { closePanel, addWorkspace } = useStore();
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
    try { await addWorkspace({ path: path.trim(), name: name.trim() || undefined }); closePanel(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <Modal label="Create a workspace" onClose={closePanel} busy={saving} className="w-[600px]">
        <ModalHead title="Create a workspace" onClose={closePanel} className="px-5 pt-5 pb-1" />
        <div className="modal-body px-5 pb-5 space-y-4">
          <div>
            <p className="text-ui text-ink-muted">A workspace is a folder on this Mac, usually a project's git repo. Its channels and their agents work inside it.</p>
          </div>
          <FolderPicker value={path} info={info} onChange={onFolder} prompt="Choose the workspace folder" />
          <label className="block text-ui font-black">Name
            <TextField className="mt-1" value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} placeholder={basename(path) || 'Workspace name'} aria-label="Workspace name" />
          </label>
          {error && <div className="text-xs text-danger">{error}</div>}
          <div className="flex gap-2 justify-end">
            <Button onClick={closePanel}>Cancel</Button>
            <Button appearance="primary" disabled={saving || !path.trim().startsWith('/')} onClick={() => void submit()}>Create workspace</Button>
          </div>
        </div>
    </Modal>
  );
}
