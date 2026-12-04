import { Button, IconButton, Tabs } from './ui/Controls.tsx';
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import hljs from 'highlight.js/lib/common';
import type { AgentFileInfo } from 'shared';
import { api } from '../api.ts';
import { baseName, extOf, fileKind, formatBytes, HLJS_LANG, localFileUrl, parseCsv, useViewer } from '../files.ts';
import { openMenuAt } from '../menu.tsx';
import { fileMenu, imageMenu } from '../menus.ts';
import Icon from './Icon.tsx';
import { CornerClose } from './Modal.tsx';
import { KIND_ICON } from './FileCards.tsx';
import { Skeleton, SkelBox, SkelLines } from './Skeleton.tsx';
import { fade, pop, slideRight, variants } from '../motion.ts';

/** Text files bigger than this are not previewed (Download still works). */
const PREVIEW_MAX = 2 * 1024 * 1024;
const CSV_ROWS = 1000;

/** The image lightbox or the file panel, whichever is open. Esc closes either. */
export default function Viewer() {
  const viewer = useViewer((s) => s.viewer);
  const close = useViewer((s) => s.close);
  useEffect(() => {
    if (!viewer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [viewer, close]);
  return (
    <AnimatePresence>
      {viewer && (viewer.kind === 'images'
        ? <Lightbox key="lightbox" images={viewer.images} start={viewer.index} />
        : <FilePanel key="file" conversationId={viewer.conversationId} path={viewer.path} />)}
    </AnimatePresence>
  );
}

function Lightbox({ images, start }: { images: { src: string; name: string }[]; start: number }) {
  const close = useViewer((s) => s.close);
  const [i, setI] = useState(start);
  const n = images.length;
  const go = (d: number) => setI((x) => (x + d + n) % n);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  const img = images[i];
  return (
    <motion.div className="lightbox" role="dialog" aria-modal="true" aria-label="Image" onClick={close} {...variants(fade)}>
      <div className="lightbox-bar corner-close-head" onClick={(e) => e.stopPropagation()}>
        <span className="truncate min-w-0">{img.name}</span>
        {n > 1 && <span className="shrink-0 opacity-70">{i + 1} / {n}</span>}
        <span className="flex-1" />
        <a className="lightbox-btn" href={img.src} target="_blank" rel="noreferrer" data-tip="Open in new tab" aria-label="Open in new tab"><Icon name="external" size={18} /></a>
        <CornerClose onClose={close} autoFocus lightbox />
      </div>
      {n > 1 && <Button appearance="plain" className="lightbox-nav left" onClick={(e) => { e.stopPropagation(); go(-1); }} data-tip="Previous image" data-tip-side="right" aria-label="Previous image"><Icon name="chevron-left" size={28} /></Button>}
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.img key={img.src} src={img.src} alt={img.name} {...variants(pop)} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => { e.stopPropagation(); openMenuAt(e, imageMenu(img.src, img.name)); }} />
      </AnimatePresence>
      {n > 1 && <Button appearance="plain" className="lightbox-nav right" onClick={(e) => { e.stopPropagation(); go(1); }} data-tip="Next image" data-tip-side="left" aria-label="Next image"><Icon name="chevron-right" size={28} /></Button>}
    </motion.div>
  );
}

function FilePanel({ conversationId, path }: { conversationId: string; path: string }) {
  const close = useViewer((s) => s.close);
  const kind = fileKind(path);
  const url = localFileUrl(conversationId, path);
  const [info, setInfo] = useState<AgentFileInfo | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState(false);
  const textual = ['markdown', 'csv', 'json', 'code', 'text'].includes(kind);

  useEffect(() => {
    let live = true;
    setInfo(null); setText(null); setError(null); setSource(false);
    api.fileInfos(conversationId, [path]).then(async ([i]) => {
      if (!live) return;
      if (!i?.exists) { setError('This file was moved or deleted.'); return; }
      setInfo(i);
      if (!textual) return;
      if ((i.size ?? 0) > PREVIEW_MAX) { setError(`Too big to preview (${formatBytes(i.size ?? 0)}). Download it instead.`); return; }
      const res = await fetch(url);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
      const t = await res.text();
      if (live) setText(t);
    }).catch((e: unknown) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [conversationId, path, url, textual]);

  return (
    <motion.div className="file-panel-wrap" onClick={close} {...variants(fade)}>
      <motion.aside variants={slideRight} className="file-panel" role="dialog" aria-modal="true" aria-label={baseName(path)} onClick={(e) => e.stopPropagation()}>
        <div className="file-panel-head corner-close-head">
          <span className="file-card-icon"><Icon name={KIND_ICON[kind]} size={18} /></span>
          <div className="min-w-0 flex-1">
            <div className="font-black truncate">{baseName(path)}</div>
            <div className="text-2xs truncate text-ink-muted" data-tip={path}>{path}{info?.size != null ? ` · ${formatBytes(info.size)}` : ''}</div>
          </div>
          {kind === 'markdown' && text != null && (
            <Tabs appearance="segmented" className="shrink-0" role="group" aria-label="View">
              <Button appearance="plain" aria-pressed={!source} onClick={() => setSource(false)}>Preview</Button>
              <Button appearance="plain" aria-pressed={source} onClick={() => setSource(true)}>Source</Button>
            </Tabs>
          )}
          {(kind === 'html' || kind === 'pdf') && info && <a className="icon-btn" href={url} target="_blank" rel="noreferrer" data-tip="Open in new tab" aria-label="Open in new tab"><Icon name="external" size={15} /></a>}
          {info && <a className="icon-btn" href={localFileUrl(conversationId, path, true)} download data-tip="Download" aria-label="Download"><Icon name="download" size={15} /></a>}
          <IconButton onClick={(e) => openMenuAt(e, fileMenu(conversationId, path, !!info))} data-tip="More" aria-label="More actions"><Icon name="more" size={15} /></IconButton>
          <CornerClose onClose={close} autoFocus />
        </div>
        <div className="file-panel-body">
          {error ? <p className="file-panel-note">{error}</p>
            : !info ? <FileSkeleton />
              : kind === 'html' ? <iframe className="file-frame" aria-label={baseName(path)} src={url} sandbox="allow-scripts allow-forms allow-popups allow-modals" />
                : kind === 'pdf' ? <iframe className="file-frame" aria-label={baseName(path)} src={url} />
                  : kind === 'image' ? <div className="p-4"><img src={url} alt={baseName(path)} className="max-w-full" /></div>
                    : !textual ? <p className="file-panel-note">No preview for this kind of file. <a className="underline" href={localFileUrl(conversationId, path, true)} download>Download it</a>.</p>
                      : text == null ? <FileSkeleton />
                        : <motion.div className="flex-1 flex flex-col min-h-0" {...variants(fade)}><TextView kind={kind} path={path} text={text} source={source} /></motion.div>}
        </div>
      </motion.aside>
    </motion.div>
  );
}

function TextView({ kind, path, text, source }: { kind: string; path: string; text: string; source: boolean }) {
  if (kind === 'markdown' && !source) {
    return <div className="msg-body file-md"><ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>{text}</ReactMarkdown></div>;
  }
  if (kind === 'csv') return <CsvTable text={text} tsv={extOf(path) === 'tsv'} />;
  return <Code text={text} lang={kind === 'markdown' ? 'markdown' : kind === 'json' ? 'json' : kind === 'code' ? HLJS_LANG[extOf(path)] ?? extOf(path) : null} />;
}

function Code({ text, lang }: { text: string; lang: string | null }) {
  const html = useMemo(() => {
    let body = text;
    if (lang === 'json') { try { body = JSON.stringify(JSON.parse(text), null, 2); } catch { /* show it as it is */ } }
    if (lang && hljs.getLanguage(lang)) return hljs.highlight(body, { language: lang }).value;
    return hljs.highlight(body, { language: 'plaintext' }).value;
  }, [text, lang]);
  return <pre className="file-code"><code className="hljs" dangerouslySetInnerHTML={{ __html: html }} /></pre>;
}

function CsvTable({ text, tsv }: { text: string; tsv: boolean }) {
  const rows = useMemo(() => parseCsv(text, tsv ? '\t' : ','), [text, tsv]);
  if (!rows.length) return <p className="file-panel-note">The file is empty.</p>;
  const [head, ...body] = rows;
  return (
    <div className="file-table-wrap">
      <table className="file-table">
        <thead><tr>{head.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
        <tbody>{body.slice(0, CSV_ROWS).map((r, i) => <tr key={i}>{head.map((_, j) => <td key={j}>{r[j] ?? ''}</td>)}</tr>)}</tbody>
      </table>
      {body.length > CSV_ROWS && <p className="file-panel-note">Showing the first {CSV_ROWS} of {body.length} rows.</p>}
    </div>
  );
}

/** A file on its way: a heading and a few paragraphs of grey lines. */
function FileSkeleton() {
  return (
    <SkelBox label="Loading file…" className="file-md flex flex-col gap-5">
      <Skeleton h={22} w="45%" />
      <SkelLines lines={4} seed={1} />
      <SkelLines lines={3} seed={4} />
      <SkelLines lines={5} seed={2} />
    </SkelBox>
  );
}
