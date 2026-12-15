import { ENGINES, type AgentEngine, type ProviderSetup } from 'shared';
import { CopyCode } from './CodexSetupModal.tsx';
import Icon from './Icon.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import { Button } from './ui/Controls.tsx';

/** What to do after the sign-in command, where it isn't just approving in the browser. */
const AFTER: Partial<Record<AgentEngine, string>> = {
  gemini: 'Antigravity starts in the same window. Choose to sign in with Google, then type /quit.',
  muse: 'Choose browser sign-in or enter a Meta API key in Muse Code.',
  minds: 'Replace YOUR_KEY with your Builder API key before you press Return.',
};

/** The steps to connect one provider. The user runs every command themselves, in their own terminal. */
export default function ProviderSetupModal({ engine, info, onCheck, onClose }: {
  engine: AgentEngine; info: ProviderSetup; onCheck: () => void; onClose: () => void;
}) {
  const { shell } = info;
  const enter = shell === 'Terminal' ? 'Return' : 'Enter';
  const installed = info.state !== 'not-installed';
  const ready = info.state === 'ready';
  const title = `Connect ${ENGINES[engine].label}`;
  const state = (done: boolean, current: boolean) => done ? 'complete' : current ? 'current' : '';
  /** A step's circle: its number, or a tick once it's finished. */
  const mark = (n: number, done: boolean) => <span className="codex-step-mark">
    {done ? <span role="img" aria-label="Done" className="grid"><Icon name="check" size={16} stroke={3.5} /></span> : n}
  </span>;
  const keyed = engine === 'minds';
  // The install command needs a tool this machine lacks (npm without Node.js): that comes first.
  const needs = !installed ? info.prerequisite ?? null : null;
  const at = needs ? 1 : 0;

  return (
    <Modal label={title} onClose={onClose} className="w-[504px]">
      <ModalHead title={title} onClose={onClose} className="px-7 pt-7 pb-2" />
      <div className="px-7 text-sm text-ink-muted overflow-y-auto">
        <p>Run these commands in {shell}.</p>
        <ol className="codex-steps provider-steps">
          {needs && <li className="current">
            {mark(1, false)}
            <div>
              <strong>Install {needs.name}</strong>
              <p>{ENGINES[engine].short} installs with npm, which comes with {needs.name}. Download it, open the installer and finish it.</p>
              <a className="task-link" href={needs.url} target="_blank" rel="noreferrer">Download {needs.name}</a>
            </div>
          </li>}
          <li className={state(installed, !needs)}>
            {mark(1 + at, installed)}
            <div>
              <strong>Install</strong>
              <p>Paste this and press {enter}. Wait for it to finish.</p>
              <div className="first-run-code"><CopyCode text={info.install} /></div>
            </div>
          </li>
          <li className={state(ready, installed)}>
            {mark(2 + at, ready)}
            <div>
              <strong>{keyed ? 'Add your API key' : 'Sign in'}</strong>
              <p>Then paste this and press {enter}.</p>
              <div className="first-run-code"><CopyCode text={info.signIn} /></div>
              <p>{AFTER[engine] ?? 'Your browser opens. Approve the sign-in there.'}</p>
            </div>
          </li>
        </ol>
      </div>
      <div className="flex justify-end px-7 pt-6 pb-7">
        {/* Done also checks again, so the card shows what changed. */}
        <Button type="button" appearance="primary" className="first-run-done" onClick={() => { onCheck(); onClose(); }}>Done</Button>
      </div>
    </Modal>
  );
}
