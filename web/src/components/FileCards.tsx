import { Button } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import type { AgentFileInfo, MessageBlock } from 'shared';
import { api } from '../api.ts';
import { agentFiles, baseName, fileKind, formatBytes, localFileUrl, useViewer, type FileKind } from '../files.ts';
import { openMenuAt } from '../menu.tsx';
import { fileMenu } from '../menus.ts';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import Icon from './Icon.tsx';

const SHOWN = 4;

export const KIND_ICON: Record<FileKind, string> = {
  markdown: 'file-text', text: 'file-text', html: 'globe', pdf: 'file', csv: 'table', json: 'code-block', code: 'code', image: 'file', other: 'file',
};
const KIND_LABEL: Record<FileKind, string> = {
  markdown: 'Markdown', text: 'Text', html: 'HTML', pdf: 'PDF', csv: 'Table', json: 'JSON', code: 'Code', image: 'Image', other: 'File',
};

/** The address an HTML file has in a preview: "<cwd>/site/index.html" → "/site/". '' for any other file. */
const pageOf = (path: string, cwd: string | null): string =>
  (cwd && path.startsWith(`${cwd}/`) && fileKind(path) === 'html' ? encodeURI(path.slice(cwd.length)).replace(/\/index\.html?$/i, '/') : '');

/** Cards for the files an agent wrote or named in a message. Written files that are gone say so; a named path that
 *  doesn't exist (or is outside the conversation's folder) shows nothing. */
export default function FileCards({ blocks, cwd, conversationId, limit = SHOWN, writtenOnly = false, pages }: {
  blocks: MessageBlock[]; cwd: string | null; conversationId: string;
  /** How many show before "Show N more". */
  limit?: number;
  /** Only the files the agents wrote, not ones their text names (the Status panel's Files tab). */
  writtenOnly?: boolean;
  /** Addresses of the pages a preview card in this chat opens ("/about.html"): those files get no card of their own. */
  pages?: ReadonlySet<string>;
}) {
  const files = agentFiles(blocks, cwd).filter((file) => (!writtenOnly || file.written) && !pages?.has(pageOf(file.path, cwd)));
  const key = files.map((f) => f.path).join('\n');
  const [infos, setInfos] = useState<AgentFileInfo[] | null>(null);
  const [all, setAll] = useState(false);
  const show = useViewer((s) => s.show);

  useEffect(() => {
    if (!key) return;
    let live = true;
    api.fileInfos(conversationId, key.split('\n')).then((r) => { if (live) setInfos(r); }).catch(() => {});
    return () => { live = false; };
  }, [conversationId, key]);

  if (!infos) {
    // Files the agent wrote almost always exist: hold their places so the message doesn't grow when they load.
    const n = Math.min(files.filter((f) => f.written).length, limit);
    if (!n) return null;
    return (
      <SkelBox label="Loading files…" className="file-cards">
        {Array.from({ length: n }, (_, i) => (
          <div key={i} className="file-card" aria-hidden>
            <span className="file-card-main"><Skeleton w={32} h={32} shape="md" /><span className="flex flex-col gap-1.5 flex-1"><Skeleton h={11} w="70%" /><Skeleton h={9} w="40%" /></span></span>
          </div>
        ))}
      </SkelBox>
    );
  }
  const written = new Set(files.filter((f) => f.written).map((f) => f.path));
  const cards = infos.filter((i) => i.exists || written.has(i.path));
  if (!cards.length) return null;
  const visible = all ? cards : cards.slice(0, limit);

  return (
    <div className="file-cards">
      {visible.map((f) => {
        const kind = fileKind(f.path);
        const open = () => show({ kind: 'file', conversationId, path: f.path });
        return (
          <div key={f.path} className={`file-card ${f.exists ? '' : 'gone'}`} data-tip={f.path} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openMenuAt(e, fileMenu(conversationId, f.path, f.exists)); }}>
            <Button appearance="plain" className="file-card-main" onClick={open} disabled={!f.exists} aria-label={`Open ${baseName(f.path)}`}>
              <span className="file-card-icon"><Icon name={KIND_ICON[kind]} size={16} /></span>
              <span className="min-w-0 text-left">
                <span className="file-card-name">{baseName(f.path)}</span>
                <span className="file-card-meta">{f.exists ? `${KIND_LABEL[kind]} · ${formatBytes(f.size ?? 0)}` : 'Moved or deleted'}</span>
              </span>
            </Button>
            {f.exists && (
              <a className="icon-btn" href={localFileUrl(conversationId, f.path, true)} download data-tip="Download" aria-label={`Download ${baseName(f.path)}`}><Icon name="download" size={14} /></a>
            )}
          </div>
        );
      })}
      {cards.length > limit && (
        <Button appearance="plain" className="file-cards-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${cards.length - limit} more`}</Button>
      )}
    </div>
  );
}
