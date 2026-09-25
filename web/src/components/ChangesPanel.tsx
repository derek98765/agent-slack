import { useCallback, useEffect, useRef, useState } from 'react';
import type { BranchChanges, ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import { liveTurnsFor, useStore } from '../store.ts';
import { formatWhen } from '../tasks.ts';
import Icon from './Icon.tsx';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The patch cut into one piece per file, keyed by the file's new path. */
export function splitPatch(patch: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const chunk of patch.split(/^(?=diff --git )/m)) {
    const m = /^diff --git a\/.+? b\/(.+)$/m.exec(chunk);
    if (m) out.set(m[1], chunk);
  }
  return out;
}

/** One file's diff with added and removed lines coloured. Only the hunks are shown, not git's header lines. */
function Diff({ chunk }: { chunk: string }) {
  const lines = chunk.split('\n');
  const start = lines.findIndex((l) => l.startsWith('@@'));
  const body = start < 0 ? lines.filter((l) => /^(Binary|new file|deleted file|rename)/.test(l)) : lines.slice(start);
  return (
    <pre className="chg-diff">
      {body.map((l, i) => (
        <div key={i} className={l.startsWith('@@') ? 'hunk' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : ''}>{l || ' '}</div>
      ))}
    </pre>
  );
}

/** A confirm dialog above Details: a close button, Esc closes it; clicking outside does not. */
function Confirm({ title, children, confirmLabel, busy, error, onConfirm, onClose }: {
  title: string; children: React.ReactNode; confirmLabel: string; busy: boolean; error: string | null;
  onConfirm: () => void; onClose: () => void;
}) {
  useEffect(() => {
    // Capture on window so Esc closes only this dialog, not the Details modal under it.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); if (!busy) onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [busy, onClose]);
  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-40">
      <div className="bg-white rounded-xl shadow-2xl w-[480px] max-w-[calc(100vw-32px)] p-5 space-y-4" role="dialog" aria-modal="true" aria-label={title}>
        <div className="flex items-center gap-3">
          <h2 className="font-black text-[21px] flex-1 min-w-0">{title}</h2>
          <button onClick={onClose} disabled={busy} className="icon-btn" title="Close" aria-label="Close"><Icon name="x" size={16} /></button>
        </div>
        <div className="text-[15px] space-y-3">{children}</div>
        {error && <div className="text-[14px]" role="alert" style={{ color: '#E01E5A' }}>{error}</div>}
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn primary" onClick={onConfirm} disabled={busy} autoFocus>{busy ? 'Working…' : confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

/** The Changes tab: what the channel's branch has against the base branch, and the buttons to merge it or open a PR. */
export default function ChangesPanel({ conv }: { conv: ConversationWithMembers }) {
  const [data, setData] = useState<BranchChanges | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openFiles, setOpenFiles] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<'merge' | 'pr' | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [moveToDone, setMoveToDone] = useState(true);
  const [removeWorktree, setRemoveWorktree] = useState(true);
  const [notice, setNotice] = useState<React.ReactNode>(null);
  const working = useStore((s) => liveTurnsFor(s.liveTurns, conv.id).length > 0);
  const workspace = useStore((s) => s.workspaces.find((w) => w.id === conv.workspaceId));

  const load = useCallback(async () => {
    setError(null);
    try { setData(await api.changes(conv.id)); } catch (e) { setData(null); setError(errText(e)); }
  }, [conv.id]);
  useEffect(() => { void load(); }, [load]);
  // Agents finishing a turn may have committed: refresh when the channel goes quiet.
  const wasWorking = useRef(working);
  useEffect(() => { if (wasWorking.current && !working) void load(); wasWorking.current = working; }, [working, load]);

  const closeDialog = useCallback(() => { setDialog(null); setDialogError(null); }, []);
  const merge = async () => {
    setBusy(true); setDialogError(null);
    try {
      const r = await api.merge(conv.id, { moveToDone: moveToDone && !!conv.taskId, removeWorktree: removeWorktree && !!data?.worktreePath });
      setDialog(null);
      setNotice(<>Merged <b>{data?.branch}</b> into <b>{data?.base}</b> ({r.commit.slice(0, 7)}).{r.worktreeError ? ` ${r.worktreeError}` : ''}</>);
      await load();
    } catch (e) { setDialogError(errText(e)); } finally { setBusy(false); }
  };
  const openPr = async () => {
    setBusy(true); setDialogError(null);
    try {
      const r = await api.openPr(conv.id);
      setDialog(null);
      setNotice(<>Opened a pull request: <a className="task-link" href={r.url} target="_blank" rel="noreferrer">{r.url}</a></>);
    } catch (e) { setDialogError(errText(e)); } finally { setBusy(false); }
  };
  const dropWorktree = async () => {
    if (!data || !workspace || !confirm(`Remove the worktree for ${data.branch}? The branch itself is kept.`)) return;
    try { await api.removeWorktree(workspace.id, data.branch); setNotice(<>Removed the worktree. The branch <b>{data.branch}</b> is kept.</>); await load(); }
    catch (e) { setError(errText(e)); }
  };

  if (error) {
    return (
      <div className="p-5 space-y-3">
        <p className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>{error}</p>
        <button className="btn" onClick={() => void load()}>Refresh</button>
      </div>
    );
  }
  if (!data) return <div className="p-5 text-[14px]" style={{ color: 'var(--ink-muted)' }}>Loading changes…</div>;

  const pieces = splitPatch(data.patch);
  const added = data.files.reduce((n, f) => n + Math.max(0, f.added), 0);
  const removed = data.files.reduce((n, f) => n + Math.max(0, f.removed), 0);
  const toggle = (p: string) => setOpenFiles((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n; });

  return (
    <div className="p-5 space-y-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-black text-[15px] flex items-center gap-1.5 flex-wrap">
            <span className="branch-chip">{data.branch}</span><Icon name="arrow-right" size={13} /><span className="branch-chip">{data.base}</span>
          </div>
          <div className="text-[14px] mt-1" style={{ color: 'var(--ink-muted)' }}>
            {data.commits.length} {data.commits.length === 1 ? 'commit' : 'commits'} · {data.files.length} {data.files.length === 1 ? 'file' : 'files'}{' '}
            <span className="chg-add">+{added}</span> <span className="chg-del">−{removed}</span>
            {data.behind > 0 && <> · {data.base} is {data.behind} {data.behind === 1 ? 'commit' : 'commits'} ahead</>}
          </div>
        </div>
        <button className="btn small" onClick={() => void load()}>Refresh</button>
      </div>

      {notice && <div className="task-report">{notice}</div>}
      {data.uncommitted.length > 0 && (
        <div className="chg-note">
          <b>{data.uncommitted.length} uncommitted {data.uncommitted.length === 1 ? 'change' : 'changes'}</b> in the worktree. They aren't part of the merge; ask the agents to commit first.
          <pre className="mt-1 text-[12px] whitespace-pre-wrap font-mono">{data.uncommitted.slice(0, 10).join('\n')}{data.uncommitted.length > 10 ? '\n…' : ''}</pre>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button className="btn primary" disabled={data.merged || working} title={working ? 'Agents are still working in this channel' : data.merged ? `Nothing to merge into ${data.base}` : undefined}
          onClick={() => { setMoveToDone(true); setRemoveWorktree(true); setDialog('merge'); }}>Merge into {data.base}</button>
        {data.canPr && <button className="btn" disabled={data.merged || working} onClick={() => setDialog('pr')}>Open PR</button>}
        {data.merged && data.worktreePath && <button className="btn" disabled={working} onClick={() => void dropWorktree()}>Remove worktree</button>}
      </div>

      {data.commits.length > 0 && (
        <div>
          <div className="text-[14px] font-black mb-1">Commits</div>
          <ul className="space-y-1 text-[14px]">
            {data.commits.map((c) => (
              <li key={c.hash} className="flex gap-2 min-w-0">
                <span className="font-mono text-[12px] pt-0.5" style={{ color: 'var(--ink-muted)' }}>{c.hash.slice(0, 7)}</span>
                <span className="truncate flex-1 min-w-0" title={c.subject}>{c.subject}</span>
                <span className="shrink-0 text-[13px]" style={{ color: 'var(--ink-muted)' }}>{c.author} · {formatWhen(c.date)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.files.length > 0 ? (
        <div>
          <div className="text-[14px] font-black mb-1">Files</div>
          <div className="space-y-1.5">
            {data.files.map((f) => {
              const chunk = pieces.get(f.path);
              const isOpen = openFiles.has(f.path);
              return (
                <div key={f.path} className="chg-file">
                  <button onClick={() => toggle(f.path)} aria-expanded={isOpen}>
                    <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={12} />
                    <span className="font-mono truncate flex-1 min-w-0">{f.path}</span>
                    {f.added < 0 ? <span style={{ color: 'var(--ink-muted)' }}>binary</span> : <><span className="chg-add">+{f.added}</span><span className="chg-del">−{f.removed}</span></>}
                  </button>
                  {isOpen && (chunk ? <Diff chunk={chunk} /> : <div className="px-3 py-2 text-[13px]" style={{ color: 'var(--ink-muted)' }}>The diff is too large to show here.</div>)}
                </div>
              );
            })}
          </div>
          {data.truncated && <p className="text-[13px] mt-2" style={{ color: 'var(--ink-muted)' }}>The diff was cut at 400 KB; some files show no diff.</p>}
        </div>
      ) : (
        <p className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>{data.merged && data.behind > 0 ? `Everything on ${data.branch} is already in ${data.base}.` : `No committed changes on ${data.branch} yet.`}</p>
      )}

      {dialog === 'merge' && (
        <Confirm title={`Merge into ${data.base}`} confirmLabel="Merge" busy={busy} error={dialogError} onConfirm={() => void merge()} onClose={closeDialog}>
          <p>Merges <b>{data.branch}</b> into <b>{data.base}</b> in <span className="font-mono text-[13px]">{data.repoPath}</span>, with a merge commit.</p>
          <p className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>Your checkout must be on {data.base} with no uncommitted changes. On a conflict nothing is changed.</p>
          {conv.taskId && <label className="flex items-center gap-2"><input type="checkbox" checked={moveToDone} onChange={(e) => setMoveToDone(e.target.checked)} />Move the task to Done</label>}
          {data.worktreePath && <label className="flex items-center gap-2"><input type="checkbox" checked={removeWorktree} onChange={(e) => setRemoveWorktree(e.target.checked)} />Remove the worktree (the branch is kept)</label>}
        </Confirm>
      )}
      {dialog === 'pr' && (
        <Confirm title="Open a pull request" confirmLabel="Push and open PR" busy={busy} error={dialogError} onConfirm={() => void openPr()} onClose={closeDialog}>
          <p>Pushes <b>{data.branch}</b> to origin and opens a pull request into <b>{data.base}</b> with the gh CLI.</p>
        </Confirm>
      )}
    </div>
  );
}
