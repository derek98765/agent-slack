import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { ProviderSetup } from 'shared';
import { api } from '../../api.ts';
import { CopyCode } from '../../components/CodexSetupModal.tsx';
import Icon from '../../components/Icon.tsx';
import Modal, { ModalHead } from '../../components/Modal.tsx';
import { Button } from '../../components/ui/Controls.tsx';
import { fade, variants } from '../../motion.ts';
import type { Connection, ManagerEngine } from './useConnections.ts';

/** How long "Connected" shows before the window closes by itself. */
const DONE_MS = 1_200;

/** Connects Claude or ChatGPT: one button that does it all in Terminal, or Do it manually, which swaps
 *  the window to the commands, with Back. It follows along by itself, and closes once the provider has really replied. */
export default function ConnectModalV2({ engine, name, info, connection, onWait, onClose }: {
  engine: ManagerEngine; name: string; info: ProviderSetup; connection: Connection; onWait: () => void; onClose: () => void;
}) {
  const [launching, setLaunching] = useState(false);
  const [launched, setLaunched] = useState(false);
  const [error, setError] = useState(false);
  const [manual, setManual] = useState(!info.automatic);
  /** Back from the commands: the button they were opened from has gone, so the main one takes the focus. */
  const [returned, setReturned] = useState(false);
  const installed = info.state !== 'not-installed';
  const needs = installed ? null : info.prerequisite ?? null;
  const expired = connection.is === 'failed' && connection.reason === 'auth';
  const connected = connection.is === 'connected';
  const testing = connection.is === 'checking';
  const enter = info.shell === 'Terminal' ? 'Return' : 'Enter';

  const close = useRef(onClose); close.current = onClose;
  // The provider's own error (a usage limit, say) shows on its option, not here.
  const refused = connection.is === 'failed' && !expired;
  useEffect(() => {
    if (!connected && !refused) return;
    const timer = setTimeout(() => close.current(), refused ? 0 : DONE_MS);
    return () => clearTimeout(timer);
  }, [connected, refused]);

  const launch = async () => {
    setError(false);
    setLaunching(true);
    try { await api.connectSetupProvider(engine); setLaunched(true); onWait(); }
    catch { setError(true); }
    finally { setLaunching(false); }
  };

  const title = `Connect ${name}`;
  const busy = connected || testing;
  const steps = manual && !busy && !needs;
  return (
    <Modal label={title} onClose={onClose} className="w-[468px]">
      <ModalHead title={title} onClose={onClose} className="px-7 pt-7 pb-2" />
      <motion.div key={steps ? 'manual' : 'main'} className="v2-connect px-7 pb-7" {...variants(fade)}>
        <div role="status" className="v2-connect-status">
          {connected ? <p className="v2-connected"><Icon name="check" size={16} stroke={3} />Connected</p>
            : testing ? <p><span className="agent-status-spinner" aria-hidden />Signed in. Checking that it replies…</p>
            : steps ? <p className="text-ink-muted">Run these commands in {info.shell}. This window updates by itself.</p>
            : launched ? <>
              <p><span className="agent-status-spinner" aria-hidden />Waiting for you to sign in…</p>
              <p className="text-ink-muted">Finish in {info.shell} and your browser. This window updates by itself.</p>
            </>
            : needs ? <p className="text-ink-muted">{name} needs {needs.name} first. Download and install it, then come back here.</p>
            : <p className="text-ink-muted">{installed
              ? `We’ll open ${info.shell}, which takes you to your browser to sign in.`
              : `We’ll open ${info.shell} and install ${name}. Your browser then opens so you can sign in.`}</p>}
        </div>
        {steps && <ol className="codex-steps provider-steps">
          {([['Install', info.install, installed], ['Sign in', info.signIn, false]] as const).map(([label, command, done], k) => (
            <li key={label} className={done ? 'complete' : k === 0 || installed ? 'current' : ''}>
              <span className="codex-step-mark">{done ? <span role="img" aria-label="Done" className="grid"><Icon name="check" size={16} stroke={3.5} /></span> : k + 1}</span>
              <div>
                <strong>{label}</strong>
                <p>{done ? 'Already installed.' : `Paste this into ${info.shell} and press ${enter}.`}</p>
                {!done && <div className="first-run-code"><CopyCode text={command} /></div>}
              </div>
            </li>
          ))}
        </ol>}
        {error && !steps && !busy && <p role="alert" className="text-danger">Couldn’t open {info.shell}. Try again, or do it manually.</p>}
        {!busy && (needs || info.automatic) && <div className="v2-connect-actions">
          {needs ? <a className="btn primary v2-connect-go" href={needs.url} target="_blank" rel="noreferrer">Download {needs.name}</a>
            : steps ? <Button type="button" autoFocus className="v2-connect-go" onClick={() => { setManual(false); setReturned(true); }}><Icon name="arrow-left" size={16} />Back</Button>
            : <>
              <Button type="button" appearance="link" className="v2-connect-manual" disabled={launching} onClick={() => setManual(true)}>Do it manually</Button>
              <Button type="button" autoFocus={returned} appearance={launched ? 'neutral' : 'primary'} className="v2-connect-go" disabled={launching} onClick={() => void launch()}>
                {launching ? `Opening ${info.shell}…` : launched ? `Open ${info.shell} again` : installed ? 'Sign in' : 'Install and sign in'}
              </Button>
            </>}
        </div>}
      </motion.div>
    </Modal>
  );
}
