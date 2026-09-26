import { useState } from 'react';
import type { DirListing } from '../api.ts';
import { useStore } from '../store.ts';
import FolderPicker from './FolderPicker.tsx';
import Icon from './Icon.tsx';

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
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-30">
      <div className="modal-box w-[600px] max-w-[calc(100vw-32px)]" role="dialog" aria-modal="true">
        <div className="modal-body p-5 space-y-4">
          <div>
            <h2 className="font-black text-[23px]">Add workspace</h2>
            <p className="text-[14px] mt-1" style={{ color: 'var(--ink-muted)' }}>A workspace is a folder on this Mac, usually a project's git repo. Its channels and their agents work inside it.</p>
          </div>
          <FolderPicker value={path} info={info} onChange={onFolder} prompt="Choose the workspace folder" />
          <label className="block text-[14px] font-black">Name
            <input className="field mt-1" value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} placeholder={basename(path) || 'Workspace name'} aria-label="Workspace name" />
          </label>
          {error && <div className="text-xs" style={{ color: '#E01E5A' }}>{error}</div>}
          <div className="flex gap-2 justify-end">
            <button className="btn" onClick={closePanel}>Cancel</button>
            <button className="btn primary" disabled={saving || !path.trim().startsWith('/')} onClick={() => void submit()}>Add workspace</button>
          </div>
        </div>
        <button className="icon-btn absolute !mt-0 top-3 right-3" onClick={closePanel} aria-label="Close" title="Close"><Icon name="x" size={16} /></button>
      </div>
    </div>
  );
}
