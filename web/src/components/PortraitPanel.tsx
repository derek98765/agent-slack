import { useEffect, useRef, useState } from 'react';
import { api, CodexSetupError, type CodexSetup } from '../api.ts';
import { portraitUrl, randomPortrait, useGeneratedPortraits, usePortraitList, type Portrait } from '../portraits.ts';
import CodexSetupModal from './CodexSetupModal.tsx';
import Icon from './Icon.tsx';
import Modal, { ModalHead } from './Modal.tsx';

/** The agent pages' portrait card: the agent's full-body portrait, whole, with Generate (a new one drawn by Codex) and
 *  Random in its top-right corner, and a pill under it to step through them or open the full list (Select). */
export default function PortraitPanel({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const list = usePortraitList();
  const n = list.length;
  const i = list.findIndex((p) => p.id === value);
  const url = portraitUrl(value);
  const step = (d: number) => { if (n) onChange(list[i < 0 ? (d > 0 ? 0 : n - 1) : (i + d + n) % n].id); };
  const gen = useGenerate((id) => { useGeneratedPortraits.getState().add(id); onChange(id); });
  const [picking, setPicking] = useState(false);
  return (
    <aside className="portrait-panel" aria-label="Portrait">
      <div className={`portrait-frame${gen.jobId ? ' busy' : ''}`} aria-busy={!!gen.jobId}>
        {url ? <img src={url} alt={`Portrait ${i + 1} of ${n}`} />
          : (
            <span className="portrait-none">
              <Icon name="user" size={56} stroke={1.5} />
              <span>{n ? 'No portrait' : 'No portraits yet'}</span>
              {!n && <span className="hint text-center">Add full-body images to <code>web/src/images/portraits</code>, or generate one.</span>}
            </span>
          )}
        {gen.jobId && (
          <span className="portrait-busy" role="status">
            <span>
              <span className="spinner" aria-hidden />
              <span>Generating a new portrait…</span>
              <span className="hint">Usually 1–2 minutes · {gen.seconds}s</span>
            </span>
          </span>
        )}
        <div className="portrait-tools">
          {gen.jobId
            ? <Tool icon="stop" label="Stop" onClick={gen.cancel} />
            : <Tool icon="sparkle" label="Generate" title="Draw a new portrait with Codex" onClick={gen.start} />}
          <Tool icon="dice" label="Random" title="Jump to a random portrait" onClick={() => onChange(randomPortrait(list, value))} disabled={!n} />
        </div>
      </div>
      {n > 0 && (
        <div className="portrait-nav">
          <button type="button" className="icon-btn" onClick={() => step(-1)} aria-label="Previous portrait" title="Previous"><Icon name="chevron-left" size={16} /></button>
          <span aria-live="polite">{i < 0 ? `${n} to pick from` : `${i + 1} of ${n}`}</span>
          <button type="button" className="icon-btn" onClick={() => step(1)} aria-label="Next portrait" title="Next"><Icon name="chevron-right" size={16} /></button>
          <button type="button" className="link-btn" onClick={() => setPicking(true)}>Select</button>
        </div>
      )}
      {gen.error && <p className="portrait-error" role="alert">{gen.error} <button type="button" className="link-btn" onClick={gen.start}>Try again</button></p>}
      {gen.setup && <CodexSetupModal setup={gen.setup} onClose={() => gen.setSetup(null)} onReady={() => { gen.setSetup(null); gen.start(); }} />}
      {picking && <PortraitPicker list={list} value={value} onClose={() => setPicking(false)} onPick={(id) => { onChange(id); setPicking(false); }} />}
    </aside>
  );
}

function Tool({ icon, label, title, onClick, disabled }: { icon: string; label: string; title?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="portrait-tool" onClick={onClick} disabled={disabled} title={title}>
      <span className="portrait-tool-circle"><Icon name={icon} size={18} /></span>
      <span>{label}</span>
    </button>
  );
}

/** Select: every portrait at once, None first. A click picks it and closes. */
function PortraitPicker({ list, value, onPick, onClose }: { list: Portrait[]; value: string | null; onPick: (id: string | null) => void; onClose: () => void }) {
  const picked = (id: string | null) => (value === id || (id === null && !portraitUrl(value)) ? 'true' : 'false');
  return (
    <Modal label="Choose a character" onClose={onClose} className="w-[640px]">
      <ModalHead title="Choose a character" onClose={onClose} />
      <div className="modal-body">
        <div className="portrait-grid" role="radiogroup" aria-label="Portraits">
          <button type="button" role="radio" aria-checked={picked(null)} className="card pickable portrait-option none" onClick={() => onPick(null)}>
            <Icon name="user" size={32} stroke={1.5} />None
            {picked(null) === 'true' && <span className="portrait-option-check"><Icon name="check" size={12} /></span>}
          </button>
          {list.map((p, k) => (
            <button key={p.id} type="button" role="radio" aria-checked={picked(p.id)} aria-label={`Portrait ${k + 1}`} className="card pickable portrait-option" onClick={() => onPick(p.id)}>
              <img src={p.url} alt="" loading="lazy" />
              {picked(p.id) === 'true' && <span className="portrait-option-check"><Icon name="check" size={12} /></span>}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

/** Starts a Codex portrait and polls it until it's done. With Codex not installed or signed in, `setup` says what's missing. */
function useGenerate(onDone: (id: string) => void) {
  const [jobId, setJobId] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<CodexSetup | null>(null);
  const done = useRef(onDone); done.current = onDone;

  useEffect(() => {
    if (!jobId) return;
    const started = Date.now();
    setSeconds(0);
    const tick = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    const poll = setInterval(() => {
      api.portraitJob(jobId).then((job) => {
        if (job.status === 'running') return;
        setJobId(null);
        if (job.status === 'done') done.current(job.portrait);
        else if (job.status === 'error') setError(job.error);
      }).catch((e: unknown) => { setJobId(null); setError(e instanceof Error ? e.message : String(e)); });
    }, 2000);
    return () => { clearInterval(tick); clearInterval(poll); };
  }, [jobId]);

  const start = () => {
    setError(null);
    api.generatePortrait().then((job) => setJobId(job.id)).catch((e: unknown) => {
      if (e instanceof CodexSetupError) setSetup(e.setup);
      else setError(e instanceof Error ? e.message : String(e));
    });
  };
  const cancel = () => { if (jobId) { void api.cancelPortraitJob(jobId).catch(() => {}); setJobId(null); } };
  return { jobId, seconds, error, setup, setSetup, start, cancel };
}
