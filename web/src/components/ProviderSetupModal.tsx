import { useState } from 'react';
import { ENGINES, type AgentEngine, type ProviderSetup } from 'shared';
import { api } from '../api.ts';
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

/** Opens Terminal for automatic setup and keeps the commands available to copy. */
export default function ProviderSetupModal({ engine, info, onClose }: {
  engine: AgentEngine; info: ProviderSetup; onClose: () => void;
}) {
  const [launching, setLaunching] = useState(false);
  const [launched, setLaunched] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  const automatic = info.automatic && !ready && !needs && !(keyed && installed);

  const connect = async () => {
    setError(null);
    setLaunching(true);
    try {
      await api.connectSetupProvider(engine);
      setLaunched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start setup in Terminal.');
    } finally {
      setLaunching(false);
    }
  };

  return (
    <Modal label={title} onClose={onClose} busy={launching} className="w-[504px]">
      <ModalHead title={title} onClose={() => { if (!launching) onClose(); }} className="px-7 pt-7 pb-2" />
      <div className={`px-7 text-sm text-ink-muted overflow-y-auto${automatic ? '' : ' pb-7'}`}>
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
              <p>{installed ? 'Already installed.' : `Paste this into ${shell} and press ${enter}. Wait for it to finish.`}</p>
              <div className="first-run-code"><CopyCode text={info.install} /></div>
            </div>
          </li>
          <li className={state(ready, installed)}>
            {mark(2 + at, ready)}
            <div>
              <strong>{keyed ? 'Add your API key' : 'Sign in'}</strong>
              <p>Paste this into {shell} and press {enter}.</p>
              <div className="first-run-code"><CopyCode text={info.signIn} /></div>
              <p>{AFTER[engine] ?? 'Your browser opens. Approve the sign-in there.'}</p>
            </div>
          </li>
        </ol>
      </div>
      {automatic && <div className="flex flex-col items-end gap-3 px-7 pt-6 pb-7">
        {launched && <p className="self-stretch text-sm text-ink-muted" role="status">{keyed ? 'When the installer finishes, use the manual command above to add your API key.' : 'Finish signing in, then close this window to refresh your connection.'}</p>}
        {error && <p className="self-stretch text-sm text-danger" role="alert">{error}</p>}
        <Button type="button" appearance="primary" className="first-run-connect" disabled={launching || launched} onClick={() => void connect()}>
          {launching ? 'Opening Terminal…' : launched ? 'Terminal opened' : installed ? 'Sign in' : 'Install now'}
        </Button>
      </div>}
    </Modal>
  );
}
