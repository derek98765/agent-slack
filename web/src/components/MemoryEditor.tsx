import { Button, TextArea } from './ui/Controls.tsx';
import { useEffect, useMemo, useState } from 'react';
import type { MemoryStatus } from 'shared';
import { ChangedError, memoryApi } from '../api.ts';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import { useSaver } from '../saveGroup.tsx';
import { ask, promptText } from '../dialog.tsx';

interface Props {
  /** `/api/agents/<id>/memory` or `/api/workspaces/<id>/team`. */
  base: string;
  /** The index file's name, for labels (MEMORY.md or TEAM.md). */
  indexName: string;
  /** The topic folder, as the index links to it (memory or topics). */
  folder: string;
  /** A line above the editor, unless what's around it already says so. */
  intro?: string;
  /** Offered when the memory is over its caps (agents only). */
  onTidy?: () => Promise<void>;
  /** False while the editor sits in a hidden tab; showing it again picks up changes made meanwhile (unsaved edits stay). */
  active?: boolean;
  /** Grow to the height around it, the text box taking what's left (a settings section), instead of a fixed height. */
  fill?: boolean;
  /** Told when there are unsaved edits (the index or the open topic), for a surrounding modal that asks before closing. */
  onDirty?: (dirty: boolean) => void;
}

const kb = (n: number) => (n < 1000 ? `${n} chars` : `${(n / 1000).toFixed(1)}k`);
const NEW_TOPIC = /^[\w][\w.-]{0,77}$/;

/** An index plus topic files. The index saves with the surrounding save group (or its own button); a topic file saves
 *  on its own. Over the caps it says so and offers Tidy memory. */
export default function MemoryEditor({ base, indexName, folder, intro, onTidy, active = true, fill = false, onDirty }: Props) {
  const mem = useMemo(() => memoryApi(base), [base]);
  const [status, setStatus] = useState<MemoryStatus | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState('');
  const [open, setOpen] = useState<string | null>(null); // null = the index
  const [topicText, setTopicText] = useState('');
  const [topicSaved, setTopicSaved] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [tidying, setTidying] = useState(false);

  const reload = () => mem.get().then((m) => { setText(m.text); setSaved(m.text); setStatus(m.status); }).catch((e) => fail(e));
  useEffect(() => { void reload(); }, [mem]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!active || text === null) return;
    mem.get().then((m) => {
      setStatus(m.status);
      // Unsaved edits stay, and so does the text they were based on: saving them then asks before overwriting.
      if (text === saved) { setText(m.text); setSaved(m.text); }
    }).catch(() => { /* keep what is shown */ });
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The file changed since it was loaded (an agent wrote to it). "Keep editing" saves nothing and keeps the edits and
   *  what they were based on, so the next save asks again. */
  const askOverwrite = (name: string) => ask({ title: `${name} changed since you opened it`, danger: true, confirmLabel: 'Overwrite', cancelLabel: 'Keep editing',
    body: `The file changed since you opened it, so an agent may have written to it. Overwrite replaces the saved file with your version, and what was added to it is lost.\n\nKeep editing saves nothing for now. Your edits stay here.` });
  /** Saves the index; false when the user chose not to overwrite a newer version. */
  const persist = async (): Promise<boolean> => {
    if (text === null) return false;
    try {
      const r = await mem.put(text, saved); setSaved(text); setStatus(r.status);
    } catch (e) {
      if (!(e instanceof ChangedError)) throw e;
      if (!(await askOverwrite(indexName))) return false;
      const r = await mem.put(text); setSaved(text); setStatus(r.status);
    }
    return true;
  };
  // An empty error stops the group's save quietly (saveAll), so the page stays open with the edits.
  const grouped = useSaver(`memory:${base}`, { dirty: text !== null && text !== saved, save: async () => { if (!(await persist())) throw new Error(''); } });
  const topicDirty = open !== null && topicText !== topicSaved;
  const dirty = topicDirty || (text !== null && text !== saved);
  useEffect(() => onDirty?.(dirty), [dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const flash = (s: string) => { setNote(s); setTimeout(() => setNote(''), 1500); };
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  const discardTopic = () => ask({ title: `Discard your changes to ${open}?`, danger: true, confirmLabel: 'Discard changes', cancelLabel: 'Keep editing', body: "Your edits haven't been saved." });
  const openTopic = async (name: string | null) => {
    if (topicDirty && !(await discardTopic())) return;
    setError(null);
    if (name === null) { setOpen(null); return; }
    try { const t = await mem.topic(name); setOpen(name); setTopicText(t.text); setTopicSaved(t.text); } catch (e) { fail(e); }
  };
  const saveTopic = async () => {
    if (open === null) return;
    setError(null);
    try {
      const r = await mem.putTopic(open, topicText, topicSaved); setTopicSaved(topicText); setStatus(r.status); flash('Saved');
    } catch (e) {
      if (!(e instanceof ChangedError)) { fail(e); return; }
      if (!(await askOverwrite(open))) return;
      try { const r = await mem.putTopic(open, topicText); setTopicSaved(topicText); setStatus(r.status); flash('Saved'); } catch (e2) { fail(e2); }
    }
  };
  const removeTopic = async () => {
    if (open === null || !(await ask({ title: `Delete ${open}?`, danger: true, confirmLabel: 'Delete', body: `The file is deleted. Remove its line from ${indexName} too.` }))) return;
    try { const r = await mem.deleteTopic(open); setStatus(r.status); setOpen(null); } catch (e) { fail(e); }
  };
  const newTopic = async () => {
    if (topicDirty && !(await discardTopic())) return;
    setError(null);
    const raw = (await promptText({ title: 'New topic file', placeholder: 'deploy', confirmLabel: 'Create', body: 'A name for the file, for example "deploy" or "code-style".' }))?.replace(/\.md$/, '');
    if (!raw) return;
    if (!NEW_TOPIC.test(raw)) { setError('Use letters, digits, - _ and . only.'); return; }
    const name = `${raw}.md`;
    if (status?.topics.some((t) => t.name === name)) { await openTopic(name); return; }
    try {
      const r = await mem.putTopic(name, `# ${raw}\n\n`);
      setStatus(r.status); setOpen(name); setTopicText(`# ${raw}\n\n`); setTopicSaved(`# ${raw}\n\n`);
      flash(`Created. Add a line for it in ${indexName}: - [${raw}](${folder}/${name}) — …`);
    } catch (e) { fail(e); }
  };
  const tidy = async () => {
    if (!onTidy) return;
    setTidying(true); setError(null);
    try { await onTidy(); flash('Asked. The reply shows in the direct chat.'); } catch (e) { fail(e); } finally { setTidying(false); }
  };

  if ((text === null || !status) && !error) {
    return (
      <SkelBox label="Loading memory…" className={`mem-editor${fill ? ' fill' : ''}`}>
        {intro && <Skeleton h={11} w="70%" />}
        <Skeleton h={11} w="45%" />
        <div className="mem-grid" aria-hidden>
          <div className="mem-files">{[0, 1, 2, 3, 4].map((i) => <span key={i} className="mem-file"><Skeleton h={11} w={`${50 + ((i * 13) % 35)}%`} /></span>)}</div>
          <Skeleton h={fill ? '100%' : '20rem'} shape="md" />
        </div>
      </SkelBox>
    );
  }
  if (text === null || !status) {
    return (
      <div className="text-sm flex items-center gap-2 text-ink-muted">
        {error ? <>Couldn't load memory: {error} <Button compact onClick={() => { setError(null); void reload(); }}>Retry</Button></> : 'Loading memory…'}
      </div>
    );
  }

  const size = `${indexName}: ${status.indexLines} ${status.indexLines === 1 ? 'line' : 'lines'} (cap ${status.limits.indexLines}) · ${status.topics.length} topic ${status.topics.length === 1 ? 'file' : 'files'} · ${kb(status.totalChars)} in all`;

  return (
    <div className={`mem-editor${fill ? ' fill' : ''}`}>
      {intro && <div className="text-xs text-ink-muted">{intro}</div>}
      {!fill && <div className="text-xs text-ink-muted">{size}</div>}
      {status.problems.length > 0 && (
        <div className="mem-warn" role="alert">
          <span className="min-w-0">Memory is over its cap: {status.problems.join('; ')}.{onTidy ? ' Tidying has the agent merge duplicates, drop stale notes and shorten the index.' : ''}</span>
          {onTidy && <Button compact className="shrink-0" disabled={tidying} onClick={() => void tidy()}>{tidying ? 'Asking…' : 'Tidy memory'}</Button>}
        </div>
      )}
      <div className="mem-grid">
        <nav className="mem-side" aria-label="Memory files">
          <div className="mem-files">
            <Button appearance="plain" className={`mem-file ${open === null ? 'active' : ''}`} aria-current={open === null || undefined} onClick={() => void openTopic(null)}>
              <span className="truncate font-bold">{indexName}</span><span>{fill && text !== saved ? 'Unsaved' : kb(status.indexChars)}</span>
            </Button>
            {status.topics.map((t) => (
              <Button appearance="plain" key={t.name} className={`mem-file ${open === t.name ? 'active' : ''}`} aria-current={open === t.name || undefined} onClick={() => void openTopic(t.name)} data-tip={`${folder}/${t.name}`}>
                <span className="truncate">{t.name}</span><span>{fill && open === t.name && topicDirty ? 'Unsaved' : kb(t.chars)}</span>
              </Button>
            ))}
          </div>
          <Button appearance="plain" className="mem-file text-accent" onClick={() => void newTopic()}>+ New topic</Button>
        </nav>
        <div className="min-w-0 min-h-0 flex flex-col gap-2">
          {open === null ? (
            <TextArea className="font-mono mem-text" value={text} onChange={(e) => setText(e.target.value)} aria-label={indexName} />
          ) : (
            <TextArea className="font-mono mem-text" value={topicText} onChange={(e) => setTopicText(e.target.value)} aria-label={open} />
          )}
          <div className="flex items-center gap-2 justify-end">
            <span className={`mem-note text-xs mr-auto ${error ? 'text-danger' : 'text-ink-muted'}`}>{error ?? (note || (fill && size))}</span>
            {open !== null && <Button appearance="danger" compact className="shrink-0 whitespace-nowrap" onClick={() => void removeTopic()}>Delete topic</Button>}
            {open !== null && <Button appearance="primary" compact className="shrink-0 whitespace-nowrap" disabled={!topicDirty} onClick={() => void saveTopic()}>Save topic</Button>}
            {open === null && !grouped && <Button appearance="primary" compact className="shrink-0 whitespace-nowrap" disabled={text === saved} onClick={() => { setError(null); void persist().then((ok) => { if (ok) flash('Saved'); }).catch(fail); }}>Save {indexName}</Button>}
          </div>
        </div>
      </div>
    </div>
  );
}
