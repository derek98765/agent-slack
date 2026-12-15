import { useEffect, useId, useRef, useState } from 'react';
import { previewId, type PreviewBlock, type PreviewStatus } from 'shared';
import { api } from '../api.ts';
import { pictureUrl, PREVIEW_LABEL, previewAddress, previewName, usePreviews } from '../previews.ts';
import { useStore } from '../store.ts';
import Icon from './Icon.tsx';
import { Skeleton } from './Skeleton.tsx';
import { Button, Pill } from './ui/Controls.tsx';

// Amber only for "this needs you now" (DESIGN.md): a start command waiting to be allowed.
const TONE: Record<PreviewStatus['state'], string | undefined> = { preparing: 'accent', running: 'success', stopped: undefined, failed: 'danger', waiting: 'warn' };

/** A page's picture: the page itself while it can be opened, greyed once it stopped. */
function Shot({ id, path, name, status, only }: { id: string; path: string; name: string; status: PreviewStatus | undefined; only: boolean }) {
  const page = status?.pages[path];
  const open = status?.state === 'running' && !page?.broken && status.url ? `${status.url}${path}` : null;
  const loading = !status || status.state === 'preparing';
  const picture = loading ? <Skeleton h="100%" />
    : page?.picture ? <img src={pictureUrl(id, path, page.picture)} alt={only ? '' : name} data-off={!open || undefined} />
    : <Icon name="globe" size={20} />;
  // With one page the button beside it opens the same, so the picture isn't a second stop for the keyboard.
  const shot = open
    ? <a className="preview-shot" href={open} target="_blank" rel="noreferrer" {...(only ? { tabIndex: -1, 'aria-hidden': true } : { 'aria-label': `Open ${name}` })}>{picture}</a>
    : <div className="preview-shot">{picture}</div>;
  if (only) return shot;
  return (
    <figure className="min-w-0">
      {shot}
      <figcaption className="preview-page" data-tip={name}>{name}{page?.broken && !loading && <span className="text-ink-muted"> (didn't open)</span>}</figcaption>
    </figure>
  );
}

/** Stage 58: the channel's work, to open in the browser. One preview runs per channel, so every card of it shows the same
 *  state, whenever it was posted. `inline`: inside a task's result card, which has the frame. */
export default function PreviewCard({ messageId, block, inline = false }: { messageId: string; block: PreviewBlock; inline?: boolean }) {
  const id = previewId(block);
  const status = usePreviews((s) => s.byId[id]);
  const load = usePreviews((s) => s.load);
  const channel = useStore((s) => s.conversations.find((c) => c.id === block.conversationId));
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const detailsId = useId();
  const commandId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  // Allow and Don't allow go away once answered: the focus moves to the card's next control (Stop, Start again).
  const [refocus, setRefocus] = useState(false);
  useEffect(() => { void load(id); }, [id, load]);

  const act = async (what: 'startPreview' | 'stopPreview' | 'allowPreview' | 'declinePreview') => {
    setError(null);
    setDetails(false);
    setBusy(true);
    const answering = what === 'allowPreview' || what === 'declinePreview';
    try { usePreviews.getState().put(await api[what](messageId)); if (answering) setRefocus(true); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  const state = status?.state;
  useEffect(() => {
    if (!refocus || state === 'waiting') return;
    setRefocus(false);
    const card = cardRef.current;
    const next = card?.querySelector<HTMLElement>('.plan-actions :is(a, button:not(:disabled))');
    (next ?? card)?.focus();
  }, [refocus, state]);
  const pages = block.pages;
  const only = pages.length === 1;
  const names = pages.map((p) => previewName(p, status));
  // The page Open preview opens: the first one that loads.
  const main = pages.find((p) => !status?.pages[p.path]?.broken) ?? pages[0];
  const gone = !channel ? 'Its channel was deleted.' : channel.archivedAt ? 'Its channel is archived, so this is no longer open.' : null;
  const note = gone
    ?? (state === 'preparing' ? (status?.installing ? 'Installing what the project needs first. This can take a few minutes.' : 'You can open it as soon as it has loaded.')
      : state === 'failed' ? status?.why
      : state === 'waiting' ? (status?.changed
        ? 'How this project starts has changed since you allowed it. It runs on your Mac, outside the agents’ sandbox, so check it before it runs.'
        : 'To show the page, the app runs this on your Mac, outside the agents’ sandbox. Agents can change it, so check it first.')
      : state === 'stopped' ? (status?.why ?? 'Start it again to open it.') : null);
  const waiting = state === 'waiting' && !gone && !!status?.command;
  const address = status?.url && state !== 'preparing' && state !== 'waiting' ? previewAddress(status.url, only ? main.path : '/') : null;

  return (
    <div ref={cardRef} tabIndex={-1} className={`preview${only ? '' : ' many'}${inline ? ' inline' : ' qc'}`} role="group" aria-label={`Preview: ${names.join(', ')}`}>
      <div className="preview-shots">{pages.map((p, i) => <Shot key={p.path} id={id} path={p.path} name={names[i]} status={status} only={only} />)}</div>
      <div className="preview-about">
        <div className="qc-head preview-head">
          <div className="min-w-0">
            <h3 className="qc-title wrap-any">{only ? names[0] : `${pages.length} pages to look at`}</h3>
            {address && <div className="preview-address wrap-any">{address}</div>}
          </div>
          <span aria-live="polite" className="shrink-0">{state ? <Pill className={TONE[gone ? 'stopped' : state]}>{PREVIEW_LABEL[gone ? 'stopped' : state]}</Pill> : <Skeleton h={18} w={58} shape="round" />}</span>
        </div>
        {note && <p className="qc-note">{note}</p>}
        {waiting && <pre id={commandId} className="preview-command">{status?.command}</pre>}
        {error && <p className="qc-note text-danger" role="alert">{error}</p>}
        {state === 'failed' && !gone && status?.detail && details && <pre id={detailsId} className="preview-detail">{status.detail}</pre>}
        {!gone && <div className="plan-actions">
          {waiting
            ? <Button appearance="primary" disabled={busy} aria-describedby={commandId} onClick={() => void act('allowPreview')}>Allow</Button>
            : state === 'running' && status?.url
            ? <a className="btn primary" href={`${status.url}${main.path}`} target="_blank" rel="noreferrer">Open preview<Icon name="external" size={13} /></a>
            : state === 'stopped' ? <Button appearance="primary" onClick={() => void act('startPreview')}><Icon name="reload" size={13} />Start again</Button>
            : state === 'failed' ? <Button appearance="primary" onClick={() => void act('startPreview')}><Icon name="reload" size={13} />Try again</Button>
            : <Button appearance="primary" disabled>Open preview<Icon name="external" size={13} /></Button>}
          {waiting && <Button appearance="link" className="preview-link" disabled={busy} onClick={() => void act('declinePreview')}>Don't allow</Button>}
          {(state === 'running' || state === 'preparing') && <Button appearance="link" className="preview-link" onClick={() => void act('stopPreview')}>Stop</Button>}
          {state === 'failed' && status?.detail && <Button appearance="link" className="preview-link" aria-expanded={details} aria-controls={detailsId} onClick={() => setDetails(!details)}>{details ? 'Hide details' : 'Show details'}</Button>}
        </div>}
      </div>
    </div>
  );
}
