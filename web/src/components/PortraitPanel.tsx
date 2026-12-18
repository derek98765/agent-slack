import { Button, IconButton, Tabs, TextArea, Card } from './ui/Controls.tsx';
import { AnimatePresence } from 'motion/react';
import { useEffect, useId, useRef, useState } from 'react';
import { api, CodexSetupError, type CodexSetup } from '../api.ts';
import { NONE_PORTRAIT_URL, canonicalPortraitId, portraitUrl, randomPortrait, useGeneratedPortraits, usePortraitList, type Portrait } from '../portraits.ts';
import CodexSetupModal from './CodexSetupModal.tsx';
import Icon from './Icon.tsx';
import Modal, { ModalHead } from './Modal.tsx';

/** The agent pages' portrait card: the agent's full-body portrait, whole, with Customize (a new one drawn by Codex from a prompt you can edit) and
 *  Random in its top-right corner, and a pill under it to step through them or open the full list (Select). */
export default function PortraitPanel({ value: savedPortrait, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const value = canonicalPortraitId(savedPortrait);
  const list = usePortraitList();
  const n = list.length;
  const i = list.findIndex((p) => p.id === value);
  const url = portraitUrl(value);
  const step = (d: number) => { if (n) onChange(list[i < 0 ? (d > 0 ? 0 : n - 1) : (i + d + n) % n].id); };
  const gen = useGenerate((id) => { useGeneratedPortraits.getState().add(id); onChange(id); });
  const [picking, setPicking] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  return (
    <aside className="portrait-panel" aria-label="Portrait">
      <div className={`portrait-frame${gen.jobId ? ' busy' : ''}`} aria-busy={!!gen.jobId}>
        {/* While a new one is drawn, the faceless figure stands in for it, shimmering. */}
        {gen.jobId && NONE_PORTRAIT_URL ? <PortraitNone generating />
          : url ? <img key={url} className="portrait-swap" src={url} alt={`Portrait ${i + 1} of ${n}`} />
          : n && NONE_PORTRAIT_URL ? <PortraitNone />
          : (
            <span className="portrait-none">
              <Icon name="user" size={50} stroke={1.5} />
              <span>{n ? 'No portrait' : 'No portraits yet'}</span>
              {!n && <span className="hint text-center">Add full-body images to <code>web/src/images/portraits</code>, or generate one.</span>}
            </span>
          )}
        {gen.jobId && (
          <span className="portrait-busy" role="status">
            <span>
              <span>Generating a new portrait…</span>
              <span className="hint">Usually 1–2 minutes · {gen.seconds}s</span>
              <Button appearance="accent" compact type="button" onClick={gen.cancel}><Icon name="stop" size={13} />Stop</Button>
            </span>
          </span>
        )}
        <div className="portrait-tools">
          <Tool icon="sparkle" label="Customize" title="Describe a new portrait for Codex to draw" onClick={() => setCustomizing(true)} disabled={!!gen.jobId} />
          <Tool icon="dice" label="Random" title="Jump to a random portrait" onClick={() => onChange(randomPortrait(list, value))} disabled={!n} />
        </div>
      </div>
      {n > 0 && (
        <div className="portrait-nav">
          <IconButton type="button" onClick={() => step(-1)} aria-label="Previous portrait" data-tip="Previous"><Icon name="chevron-left" size={14} /></IconButton>
          <span aria-live="polite">{i < 0 ? `${n} to pick from` : `${i + 1} of ${n}`}</span>
          <IconButton type="button" onClick={() => step(1)} aria-label="Next portrait" data-tip="Next"><Icon name="chevron-right" size={14} /></IconButton>
          <Button appearance="link" type="button" onClick={() => setPicking(true)}>Select</Button>
        </div>
      )}
      {gen.error && <p className="portrait-error" role="alert">{gen.error} <Button appearance="link" type="button" onClick={gen.retry}>Try again</Button></p>}
      <AnimatePresence>
      {gen.setup && <CodexSetupModal key="setup" setup={gen.setup} onClose={() => gen.setSetup(null)} onReady={() => { gen.setSetup(null); gen.retry(); }} />}
      {customizing && <PromptModal key="prompt" onClose={() => setCustomizing(false)} onGenerate={(prompt) => { setCustomizing(false); gen.start(prompt); }} />}
      {picking && <PortraitPicker key="picker" list={list} value={value} onClose={() => setPicking(false)} onPick={(id) => { onChange(id); setPicking(false); }} />}
      </AnimatePresence>
    </aside>
  );
}

/** The faceless figure for "no portrait". `generating` adds a band of light sweeping across the figure and a slow fade in and out. */
export function PortraitNone({ generating = false }: { generating?: boolean }) {
  if (!NONE_PORTRAIT_URL) return null;
  return (
    <span className={`portrait-none-img${generating ? ' generating' : ''}`}>
      <img src={NONE_PORTRAIT_URL} alt={generating ? '' : 'No portrait'} />
      {generating && <img className="portrait-shine" src={NONE_PORTRAIT_URL} alt="" aria-hidden />}
    </span>
  );
}

function Tool({ icon, label, title, onClick, disabled }: { icon: string; label: string; title?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <Button appearance="plain" type="button" className="portrait-tool" onClick={onClick} disabled={disabled} data-tip={title}>
      <span className="portrait-tool-circle"><Icon name={icon} size={16} /></span>
      <span>{label}</span>
    </Button>
  );
}

/** Select: every portrait at once, None first. A click picks it and closes. */
function PortraitPicker({ list, value, onPick, onClose }: { list: Portrait[]; value: string | null; onPick: (id: string | null) => void; onClose: () => void }) {
  const picked = (id: string | null) => (value === id || (id === null && !portraitUrl(value)) ? 'true' : 'false');
  return (
    <Modal label="Choose an appearance" onClose={onClose} className="w-[576px]">
      <ModalHead title="Choose an appearance" onClose={onClose} />
      <div className="modal-body">
        <div className="portrait-grid" role="radiogroup" aria-label="Portraits">
          <Card as="button" pickable type="button" role="radio" aria-checked={picked(null)} className="portrait-option none" onClick={() => onPick(null)}>
            {NONE_PORTRAIT_URL ? <img src={NONE_PORTRAIT_URL} alt="" /> : <Icon name="user" size={29} stroke={1.5} />}
            <span className="portrait-option-label">None</span>
            {picked(null) === 'true' && <span className="portrait-option-check"><Icon name="check" size={11} /></span>}
          </Card>
          {list.map((p, k) => (
            <Card as="button" pickable key={p.id} type="button" role="radio" aria-checked={picked(p.id)} aria-label={`Portrait ${k + 1}`} className="portrait-option" onClick={() => onPick(p.id)}>
              <img src={p.url} alt="" loading="lazy" />
              {picked(p.id) === 'true' && <span className="portrait-option-check"><Icon name="check" size={11} /></span>}
            </Card>
          ))}
        </div>
      </div>
    </Modal>
  );
}

/** Customize: a fresh random character's prompt to read or rewrite before Codex draws it. Male / Female swap in a new one. */
function PromptModal({ onGenerate, onClose }: { onGenerate: (prompt: string) => void; onClose: () => void }) {
  const id = useId();
  const [prompt, setPrompt] = useState<string | null>(null);
  const [gender, setGender] = useState<'man' | 'woman' | 'person'>('man');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const ask = useRef(0);
  const load = (g?: 'man' | 'woman') => {
    const n = ++ask.current;
    if (g) setGender(g);
    setLoading(true); setError(null);
    api.portraitPrompt(g).then((r) => { if (n === ask.current) { setPrompt(r.prompt); setGender(r.gender); } })
      .catch((e: unknown) => { if (n === ask.current) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (n === ask.current) setLoading(false); });
  };
  useEffect(() => { load('man'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const text = prompt ?? '';
  return (
    <Modal labelledBy={id} onClose={onClose} className="w-[576px]">
      <ModalHead id={id} title="Customize appearance" onClose={onClose} />
      <div className="px-5">
        <p className="text-sm text-ink-muted mb-3">This is the prompt Codex will draw from. Edit it to change the character, then generate.</p>
        <div className="flex items-center gap-2 mb-3">
          <Tabs appearance="segmented" className="wide gender" role="group" aria-label="Gender">
            <Button appearance="plain" type="button" className="male" aria-pressed={gender === 'man'} onClick={() => load('man')}><Icon name="male" size={14} />Male</Button>
            <Button appearance="plain" type="button" className="female" aria-pressed={gender === 'woman'} onClick={() => load('woman')}><Icon name="female" size={14} />Female</Button>
          </Tabs>
          <IconButton type="button" onClick={() => load(gender === 'person' ? undefined : gender)} disabled={loading} aria-label="Use another prompt" data-tip="Use another prompt">
            <Icon name="refresh" size={14} />
          </IconButton>
        </div>
        {error ? <p className="portrait-error" role="alert">{error}</p>
          : prompt === null ? <p className="text-sm text-ink-muted flex items-center gap-2"><span className="spinner small" aria-hidden />Writing a prompt…</p>
          : <TextArea className="prompt-field" rows={12} value={text} onChange={(e) => setPrompt(e.target.value)} aria-label="Prompt" aria-busy={loading} autoFocus />}
      </div>
      <div className="expand-foot">
        <span className="text-ui mr-auto text-ink-muted">{text.length.toLocaleString()} characters</span>
        <Button type="button" onClick={onClose}>Cancel</Button>
        <Button appearance="primary" type="button" onClick={() => onGenerate(text.trim())} disabled={loading || !text.trim() || text.length > 8000}>Generate Image</Button>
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
  const lastPrompt = useRef('');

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

  const start = (prompt: string) => {
    lastPrompt.current = prompt;
    setError(null);
    api.generatePortrait(prompt).then((job) => setJobId(job.id)).catch((e: unknown) => {
      if (e instanceof CodexSetupError) setSetup(e.setup);
      else setError(e instanceof Error ? e.message : String(e));
    });
  };
  const retry = () => start(lastPrompt.current);
  const cancel = () => { if (jobId) { void api.cancelPortraitJob(jobId).catch(() => {}); setJobId(null); } };
  return { jobId, seconds, error, setup, setSetup, start, retry, cancel };
}
