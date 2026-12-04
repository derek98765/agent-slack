import { AnimatePresence } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BranchChanges, ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import { liveTurnsFor, useStore } from '../store.ts';
import { formatWhen } from '../tasks.ts';
import Icon from './Icon.tsx';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import { ask } from '../dialog.tsx';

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

/** A confirm dialog above Details. */
function Confirm({ title, children, confirmLabel, busy, error, onConfirm, onClose }: {
  title: string; children: React.ReactNode; confirmLabel: string; busy: boolean; error: string | null;
  onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Modal label={title} onClose={onClose} busy={busy} top className="w-[480px]">
      <ModalHead title={title} onClose={onClose} small />
      <div className="px-5 pb-5 space-y-4">
        <div className="text-sm space-y-3">{children}</div>
        {error && <div className="text-ui text-danger" role="alert">{error}</div>}
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn primary" onClick={onConfirm} disabled={busy} autoFocus>{busy ? 'Working…' : confirmLabel}</button>
        </div>
      </div>
    </Modal>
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
    if (!data || !workspace || !(await ask({ title: 'Remove the worktree?', danger: true, confirmLabel: 'Remove worktree', body: `The worktree for ${data.branch} is removed. The branch itself is kept.` }))) return;
    try { await api.removeWorktree(workspace.id, data.branch); setNotice(<>Removed the worktree. The branch <b>{data.branch}</b> is kept.</>); await load(); }
    catch (e) { setError(errText(e)); }
  };

  if (error) {
    return (
      <div className="details-stack">
        <div className="empty col">
          <div className="empty-title">Couldn't load the code changes</div>
          <div className="empty-text">{error}</div>
          <button className="btn mt-2" onClick={() => void load()}>Try again</button>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <SkelBox label="Loading changes…" className="details-stack">
        <div className="details-card" aria-hidden>
          <Skeleton h={15} w={200} /><Skeleton h={11} w="60%" className="mt-3" />
          <span className="flex gap-2 mt-4"><Skeleton h={32} w={96} shape="md" /><Skeleton h={32} w={140} shape="md" /></span>
        </div>
        <div className="flex flex-col gap-2" aria-hidden>
          {[0, 1, 2, 3].map((i) => <div key={i} className="chg-file"><span className="flex items-center gap-3 px-3 py-2"><Skeleton h={11} w={`${35 + ((i * 19) % 40)}%`} /><Skeleton h={11} w={48} className="ml-auto" /></span></div>)}
        </div>
      </SkelBox>
    );
  }
  const nothing = data.commits.length === 0 && data.files.length === 0 && data.uncommitted.length === 0;
  if (nothing && !notice) {
    return (
      <div className="details-stack">
        <div className="empty col">
          <div className="empty-title">No code changes yet</div>
          <div className="empty-text">
            The agents in this channel work on their own branch, <b>{data.branch}</b>. When they commit changes there, you can review them here and merge them into <b>{data.base}</b> or open a pull request.
          </div>
          <button className="btn mt-2" onClick={() => void load()}>Refresh</button>
        </div>
      </div>
    );
  }

  const pieces = splitPatch(data.patch);
  const added = data.files.reduce((n, f) => n + Math.max(0, f.added), 0);
  const removed = data.files.reduce((n, f) => n + Math.max(0, f.removed), 0);
  const whyNot = working ? 'Agents are still working in this channel' : data.merged ? `Nothing to merge into ${data.base}` : undefined;
  const toggle = (p: string) => setOpenFiles((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n; });

  return (
    <div className="details-stack">
      <p className="text-ui text-ink-muted">What the agents changed on <b>{data.branch}</b>, compared with <b>{data.base}</b>. Review it, then merge it or open a pull request.</p>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-black text-sm flex items-center gap-1.5 flex-wrap">
            <span className="branch-chip">{data.branch}</span><Icon name="arrow-right" size={13} /><span className="branch-chip">{data.base}</span>
          </div>
          <div className="text-ui mt-1 text-ink-muted">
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
          <pre className="mt-1 text-2xs whitespace-pre-wrap font-mono">{data.uncommitted.slice(0, 10).join('\n')}{data.uncommitted.length > 10 ? '\n…' : ''}</pre>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button className="btn primary" disabled={data.merged || working} data-tip={whyNot} aria-description={whyNot}
          onClick={() => { setMoveToDone(true); setRemoveWorktree(true); setDialog('merge'); }}>Merge into {data.base}</button>
        {data.canPr && <button className="btn" disabled={data.merged || working} onClick={() => setDialog('pr')}>Open PR</button>}
        {data.merged && data.worktreePath && <button className="btn" disabled={working} onClick={() => void dropWorktree()}>Remove worktree</button>}
      </div>

      {data.commits.length > 0 && (
        <div>
          <div className="text-ui font-black mb-1">Commits</div>
          <ul className="space-y-1 text-ui">
            {data.commits.map((c) => (
              <li key={c.hash} className="flex gap-2 min-w-0">
                <span className="font-mono text-2xs pt-0.5 text-ink-muted">{c.hash.slice(0, 7)}</span>
                <span className="truncate flex-1 min-w-0" data-tip={c.subject}>{c.subject}</span>
                <span className="shrink-0 text-xs text-ink-muted">{c.author} · {formatWhen(c.date)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.files.length > 0 ? (
        <div>
          <div className="text-ui font-black mb-1">Files</div>
          <div className="space-y-1.5">
            {data.files.map((f) => {
              const chunk = pieces.get(f.path);
              const isOpen = openFiles.has(f.path);
              return (
                <div key={f.path} className="chg-file">
                  <button onClick={() => toggle(f.path)} aria-expanded={isOpen}>
                    <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={12} />
                    <span className="font-mono truncate flex-1 min-w-0">{f.path}</span>
                    {f.added < 0 ? <span className="text-ink-muted">binary</span> : <><span className="chg-add">+{f.added}</span><span className="chg-del">−{f.removed}</span></>}
                  </button>
                  {isOpen && (chunk ? <Diff chunk={chunk} /> : <div className="px-3 py-2 text-xs text-ink-muted">The diff is too large to show here.</div>)}
                </div>
              );
            })}
          </div>
          {data.truncated && <p className="text-xs mt-2 text-ink-muted">The diff was cut at 400 KB; some files show no diff.</p>}
        </div>
      ) : (
        <p className="text-ui text-ink-muted">{data.merged && data.behind > 0 ? `Everything on ${data.branch} is already in ${data.base}.` : `No committed changes on ${data.branch} yet.`}</p>
      )}

      <AnimatePresence>
      {dialog === 'merge' && (
        <Confirm key="merge" title={`Merge into ${data.base}`} confirmLabel="Merge" busy={busy} error={dialogError} onConfirm={() => void merge()} onClose={closeDialog}>
          <p>Merges <b>{data.branch}</b> into <b>{data.base}</b> in <span className="font-mono text-xs">{data.repoPath}</span>, with a merge commit.</p>
          <p className="text-ui text-ink-muted">Your checkout must be on {data.base} with no uncommitted changes. On a conflict nothing is changed.</p>
          {conv.taskId && <label className="flex items-center gap-2"><input type="checkbox" checked={moveToDone} onChange={(e) => setMoveToDone(e.target.checked)} />Move the task to Done</label>}
          {data.worktreePath && <label className="flex items-center gap-2"><input type="checkbox" checked={removeWorktree} onChange={(e) => setRemoveWorktree(e.target.checked)} />Remove the worktree (the branch is kept)</label>}
        </Confirm>
      )}
      {dialog === 'pr' && (
        <Confirm key="pr" title="Open a pull request" confirmLabel="Push and open PR" busy={busy} error={dialogError} onConfirm={() => void openPr()} onClose={closeDialog}>
          <p>Pushes <b>{data.branch}</b> to origin and opens a pull request into <b>{data.base}</b> with the gh CLI.</p>
        </Confirm>
      )}
      </AnimatePresence>
    </div>
  );
}
