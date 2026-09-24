import { useEffect, useState } from 'react';
import { api, type DirListing } from '../api.ts';

/** Picks a folder on this machine: browse from the home folder or type an absolute path. `onChange` fires with the
 *  folder currently shown (the one that would be chosen) and what git says about it. */
export default function FolderBrowser({ value, onChange }: { value: string; onChange: (path: string, info: DirListing | null) => void }) {
  const [listing, setListing] = useState<DirListing | null>(null);
  const [typed, setTyped] = useState(value);
  const [error, setError] = useState<string | null>(null);

  const go = async (path?: string) => {
    setError(null);
    try {
      const l = await api.dirs(path);
      setListing(l);
      setTyped(l.path);
      onChange(l.path, l);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  useEffect(() => { void go(value || undefined); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onType = (v: string) => {
    setTyped(v);
    onChange(v, null);
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input className="field font-mono text-[13px]" value={typed} onChange={(e) => onType(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void go(typed); } }} placeholder="/absolute/path/to/folder" aria-label="Folder path" spellCheck={false} />
        <button className="btn" onClick={() => void go(typed)} type="button">Go</button>
      </div>
      <div className="folder-list">
        <button type="button" className="folder-row" disabled={!listing?.parent} onClick={() => void go(listing?.parent ?? undefined)}>
          <span className="w-5 text-center">↑</span><span className="truncate" style={{ color: 'var(--ink-muted)' }}>{listing?.parent ?? 'root'}</span>
        </button>
        {listing && !listing.exists && <div className="px-3 py-2 text-[13px]" style={{ color: '#E01E5A' }}>This folder does not exist yet. Creating a workspace here will make it.</div>}
        {listing?.dirs.map((d) => (
          <button type="button" key={d.path} className="folder-row" onClick={() => void go(d.path)} title={d.path}>
            <span className="w-5 text-center">{d.isGit ? '⎇' : '📁'}</span><span className="truncate">{d.name}</span>
          </button>
        ))}
        {listing?.exists && listing.dirs.length === 0 && <div className="px-3 py-2 text-[13px]" style={{ color: 'var(--ink-muted)' }}>No subfolders.</div>}
      </div>
      {error && <div className="text-xs" style={{ color: '#E01E5A' }}>{error}</div>}
    </div>
  );
}

/** One line on what the folder is: git branch or plain folder. */
export function GitNote({ info }: { info: DirListing | null }) {
  if (!info) return <span style={{ color: 'var(--ink-muted)' }}>Press Go or Enter to check the folder.</span>;
  if (!info.exists) return <span style={{ color: 'var(--ink-muted)' }}>Will be created.</span>;
  if (!info.isGit) return <span style={{ color: 'var(--ink-muted)' }}>Not a git repo: agents will work directly in this folder.</span>;
  return <span>Git repo on <b>{info.branch ?? 'a detached HEAD'}</b>. Agents will work in worktrees on their own branches; <b>{info.defaultBranch}</b> is never touched.</span>;
}
