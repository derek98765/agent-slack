import { Button, IconButton } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import { api, type CodexSetup } from '../api.ts';
import Icon from './Icon.tsx';
import Modal, { ModalHead } from './Modal.tsx';

/** Shown when Generate Image is clicked without Codex ready: install it (brew or npm, run by the server) and sign in (the
 *  browser opens), each also as a command to copy. Once Codex is signed in, "Generate portrait" carries on. */
export default function CodexSetupModal({ setup: first, onClose, onReady }: { setup: CodexSetup; onClose: () => void; onReady: () => void }) {
  const [setup, setSetup] = useState(first);
  const [installing, setInstalling] = useState(false);
  const [output, setOutput] = useState<string | null>(null);
  const [waitingLogin, setWaitingLogin] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // While the browser sign-in is open, check every 2s whether it finished.
  useEffect(() => {
    if (!waitingLogin) return;
    const t = setInterval(() => { api.codexSetup().then((s) => { setSetup(s); if (!s.needs) setWaitingLogin(false); }).catch(() => {}); }, 2000);
    return () => clearInterval(t);
  }, [waitingLogin]);

  const install = () => {
    setInstalling(true); setError(null); setOutput(null);
    api.installCodex().then((r) => { setSetup(r.setup); if (!r.ok || r.setup.needs === 'install') setOutput(r.output || 'The install did not finish.'); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setInstalling(false));
  };
  const login = () => { setError(null); api.loginCodex().then(() => setWaitingLogin(true)).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e))); };

  const installed = setup.needs !== 'install';
  const ready = !setup.needs;
  return (
    <Modal label="Set up Codex to generate portraits" onClose={onClose} busy={installing} top className="w-[560px]">
      <ModalHead title="Set up Codex to generate portraits" onClose={onClose} className="px-7 pt-7 pb-2" />
      <div className="px-7 text-sm text-ink-muted">
        <p>New portraits are drawn by the Codex CLI from OpenAI, using your ChatGPT sign-in. It's a one-time setup on this laptop.</p>
        <ol className="codex-steps">
          <li className={installed ? 'done' : 'current'}>
            <span className="codex-step-mark">{installed ? <Icon name="check" size={14} /> : '1'}</span>
            <div>
              <strong>Install Codex</strong>
              {installed ? <p>Installed.</p> : (
                <>
                  <p>Runs <CopyCode text={setup.installCommand} /> for you, or run it in a terminal yourself.</p>
                  <Button appearance="primary" type="button" onClick={install} disabled={installing}>
                    {installing ? <><span className="spinner small" aria-hidden />Installing…</> : 'Install Codex'}
                  </Button>
                  {output && <pre className="codex-output">{output}</pre>}
                </>
              )}
            </div>
          </li>
          <li className={ready ? 'done' : installed ? 'current' : ''}>
            <span className="codex-step-mark">{ready ? <Icon name="check" size={14} /> : '2'}</span>
            <div>
              <strong>Sign in</strong>
              {ready ? <p>Signed in.</p> : (
                <>
                  <p>Opens your browser to sign in with ChatGPT, or run <CopyCode text="codex login" /> in a terminal.</p>
                  {installed && (
                    <Button appearance="primary" type="button" onClick={login} disabled={waitingLogin}>
                      {waitingLogin ? <><span className="spinner small" aria-hidden />Waiting for the browser…</> : 'Sign in'}
                    </Button>
                  )}
                </>
              )}
            </div>
          </li>
        </ol>
        {error && <p className="text-danger" role="alert">{error}</p>}
      </div>
      <div className="flex gap-3 justify-end px-7 pt-6 pb-7">
        <Button type="button" onClick={onClose} disabled={installing}>{ready ? 'Close' : 'Not now'}</Button>
        <Button appearance="primary" type="button" className="inline-flex items-center gap-1.5" onClick={onReady} disabled={!ready}><Icon name="sparkle" size={14} />Generate Image</Button>
      </div>
    </Modal>
  );
}

export function CopyCode({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="copy-code">
      <code>{text}</code>
      <IconButton type="button" aria-label={`Copy ${text}`} data-tip={copied ? 'Copied' : 'Copy'}
        onClick={() => { void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>
        <Icon name={copied ? 'check' : 'copy'} size={14} className={copied ? 'copy-done' : undefined} />
      </IconButton>
    </span>
  );
}
