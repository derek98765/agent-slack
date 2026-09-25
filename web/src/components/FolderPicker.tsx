import { useState } from 'react';
import { api, type DirListing } from '../api.ts';

/** Picks a folder on this Mac: Browse opens the native Finder dialog, and the chosen path shows read-only in the
 *  field as a confirmation, with what git says about it. `onChange` fires with the chosen folder. */
export default function FolderPicker({ value, info, onChange, prompt, placeholder = 'No folder selected' }: {
  value: string;
  info: DirListing | null;
  onChange: (path: string, info: DirListing | null) => void;
  prompt?: string;
  placeholder?: string;
}) {
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = async () => {
    setWaiting(true); setError(null);
    try {
      const r = await api.pickFolder(prompt);
      if (r.path) onChange(r.path, r.info);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setWaiting(false); }
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input className="field font-mono text-[13px]" value={value} readOnly placeholder={placeholder} aria-label="Selected folder" title={value} />
        <button type="button" className="btn shrink-0" disabled={waiting} onClick={() => void choose()}>{waiting ? 'Choosing…' : 'Browse…'}</button>
      </div>
      {value && <div className="text-[13px]"><GitNote info={info} /></div>}
      {error && <div className="text-xs" style={{ color: '#E01E5A' }}>{error}</div>}
    </div>
  );
}

/** One line on what the folder is: git branch or plain folder. */
export function GitNote({ info }: { info: DirListing | null }) {
  if (!info) return null;
  if (!info.exists) return <span style={{ color: 'var(--ink-muted)' }}>Will be created.</span>;
  if (!info.isGit) return <span style={{ color: 'var(--ink-muted)' }}>Not a git repo: agents will work directly in this folder.</span>;
  return <span>Git repo on <b>{info.branch ?? 'a detached HEAD'}</b>. Agents will work in worktrees on their own branches; <b>{info.defaultBranch}</b> is never touched.</span>;
}
