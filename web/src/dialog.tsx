import { Button, TextField } from './components/ui/Controls.tsx';
import { Checkbox } from './components/ui/Checkbox.tsx';
import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { create } from 'zustand';
import Modal, { ModalHead } from './components/Modal.tsx';

// Our own confirm / alert / prompt, in the app's modal (never the browser's). Each returns a promise, so a call site
// reads like the browser version: `if (!(await ask({ ... }))) return;`. `<DialogHost />` (in App.tsx) draws them.

export interface AskOptions {
  title: string;
  /** The line(s) under the title: what happens and what is kept. Blank lines split paragraphs. */
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button, for deleting or clearing. */
  danger?: boolean;
}
interface ConfirmOptions extends AskOptions {
  checkbox?: { label: string; hint?: string; checked?: boolean };
}
interface ConfirmAnswer { checked: boolean }

export interface PromptOptions extends Omit<AskOptions, 'danger'> {
  value?: string;
  placeholder?: string;
}

export interface ChoiceOptions {
  title: string;
  body?: string;
  /** One button each, in order, after Cancel. The first is the main one (`primary`); `danger` makes one red. */
  choices: { value: string; label: string; danger?: boolean }[];
}

type Open =
  | { id: number; kind: 'choice'; opts: ChoiceOptions; done: (v: string | null) => void }
  | { id: number; kind: 'ask'; opts: ConfirmOptions; done: (v: ConfirmAnswer | null) => void }
  | { id: number; kind: 'tell'; opts: AskOptions; done: () => void }
  | { id: number; kind: 'prompt'; opts: PromptOptions; done: (v: string | null) => void };

export const useDialogs = create<{ list: Open[] }>(() => ({ list: [] }));
let nextId = 1;
const push = (d: Open) => useDialogs.setState((s) => ({ list: [...s.list, d] }));
const drop = (id: number) => useDialogs.setState((s) => ({ list: s.list.filter((d) => d.id !== id) }));

/** Asks to confirm; true when the user presses the confirm button. Esc, × and the backdrop count as Cancel. */
export function ask(opts: AskOptions): Promise<boolean> {
  return askWithCheckbox(opts).then((answer) => answer !== null);
}

/** Confirms an action and returns its optional checkbox choice. Cancel always resolves to null. */
export function askWithCheckbox(opts: ConfirmOptions): Promise<ConfirmAnswer | null> {
  return new Promise((resolve) => { const id = nextId++; push({ id, kind: 'ask', opts, done: (v) => { drop(id); resolve(v); } }); });
}

/** Offers several actions beside Cancel; resolves to the chosen `value`, or null on Cancel, Esc, × or the backdrop. */
export function choose(opts: ChoiceOptions): Promise<string | null> {
  return new Promise((resolve) => { const id = nextId++; push({ id, kind: 'choice', opts, done: (v) => { drop(id); resolve(v); } }); });
}

/** Shows a message with one OK button (an error, usually). */
export function tell(message: string, title = 'Something went wrong'): Promise<void> {
  return new Promise((resolve) => { const id = nextId++; push({ id, kind: 'tell', opts: { title, body: message }, done: () => { drop(id); resolve(); } }); });
}

/** Asks for one line of text; null on Cancel. The value is trimmed. */
export function promptText(opts: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => { const id = nextId++; push({ id, kind: 'prompt', opts, done: (v) => { drop(id); resolve(v); } }); });
}

/** The message of anything thrown, for `tell`. */
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function DialogHost() {
  const list = useDialogs((s) => s.list);
  return <AnimatePresence>{list.map((d) => <Dialog key={d.id} d={d} />)}</AnimatePresence>;
}

function Dialog({ d }: { d: Open }) {
  const [value, setValue] = useState(d.kind === 'prompt' ? d.opts.value ?? '' : '');
  const [checked, setChecked] = useState(d.kind === 'ask' && !!d.opts.checkbox?.checked);
  const cancel = () => (d.kind === 'ask' ? d.done(null) : d.kind === 'choice' ? d.done(null) : d.kind === 'prompt' ? d.done(null) : d.done());
  const ok = () => {
    if (d.kind === 'choice') return;
    if (d.kind === 'ask') d.done({ checked });
    else if (d.kind === 'prompt') { const v = value.trim(); if (v) d.done(v); }
    else d.done();
  };
  const danger = d.kind === 'ask' && d.opts.danger;
  return (
    <Modal label={d.opts.title} onClose={cancel} top className="w-[432px] dialog">
      <ModalHead title={d.opts.title} onClose={cancel} small className="px-6 pt-6 pb-2" />
      <form className="px-6 pb-6" onSubmit={(e) => { e.preventDefault(); ok(); }}>
        {d.opts.body && <div className="dialog-body">{d.opts.body.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>}
        {d.kind === 'ask' && d.opts.checkbox && (
          <label className="mt-4 flex w-fit items-start gap-2 text-ui">
            <Checkbox className="mt-0.5" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            <span>
              <span className="font-bold">{d.opts.checkbox.label}</span>
              {d.opts.checkbox.hint && <span className="block text-xs text-ink-muted">{d.opts.checkbox.hint}</span>}
            </span>
          </label>
        )}
        {d.kind === 'prompt' && (
          <TextField className="mt-3" value={value} onChange={(e) => setValue(e.target.value)} placeholder={d.opts.placeholder}
            autoFocus onFocus={(e) => e.currentTarget.select()} aria-label={d.opts.title} />
        )}
        <div className="flex gap-3 justify-end pt-6">
          {d.kind !== 'tell' && <Button type="button" onClick={cancel} autoFocus={danger}>{('cancelLabel' in d.opts && d.opts.cancelLabel) || 'Cancel'}</Button>}
          {d.kind === 'choice' && d.opts.choices.map((c, i) => (
            <Button key={c.value} type="button" className={`${c.danger ? 'danger' : i === 0 ? 'primary' : ''}`} autoFocus={i === 0} onClick={() => d.done(c.value)}>{c.label}</Button>
          ))}
          {d.kind !== 'choice' && <Button type="submit" className={`${danger ? 'danger' : 'primary'}`} autoFocus={d.kind !== 'prompt' && !danger}
            disabled={d.kind === 'prompt' && !value.trim()}>{d.opts.confirmLabel ?? (d.kind === 'tell' ? 'OK' : 'Confirm')}</Button>}
        </div>
      </form>
    </Modal>
  );
}
