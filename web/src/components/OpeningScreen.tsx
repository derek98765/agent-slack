import { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { fade, variants } from '../motion.ts';
import { useSetup } from '../setup.ts';
import logo from '../images/logo/snack-logo-square.svg';
import Icon from './Icon.tsx';
import { Button } from './ui/Controls.tsx';

/** Seconds between tries while the server doesn't answer: quick at first, then every 15s. */
const RETRY_AFTER = [2, 4, 8, 15];
/** After this many failed tries, say how to start the server again. */
const HINT_AFTER = 3;

/** What shows before setup's state is in: a calm "Opening Headquartr" while it loads, then, if it fails, what went
 *  wrong in plain words. A server that doesn't answer (down, or still starting) is tried again by itself with a
 *  countdown; an answer that refuses waits for Try again. The technical line sits under Show details. */
export default function OpeningScreen() {
  const { error, loading, load } = useSetup();
  const [tries, setTries] = useState(0);
  const [left, setLeft] = useState<number | null>(null);
  const [details, setDetails] = useState(false);
  const detailsId = useId();
  const retryRef = useRef<HTMLButtonElement>(null);
  const unreachable = !!error?.unreachable;

  const retry = () => { if (!loading) { setLeft(null); void load(); } };

  // Count a failed try each time one ends in an error, and start the countdown to the next while the server is away.
  useEffect(() => {
    if (!error || loading) return;
    setTries((n) => n + 1);
    if (error.unreachable) setLeft(RETRY_AFTER[Math.min(tries, RETRY_AFTER.length - 1)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error, loading]);

  useEffect(() => {
    if (left === null || loading) return;
    if (left <= 0) { setLeft(null); void load(); return; }
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left, loading, load]);

  // The first error moves the focus to Try again, so Enter retries; later ones leave it where it is.
  const failed = !!error;
  useEffect(() => { if (failed) retryRef.current?.focus(); }, [failed]);

  const status = loading ? 'Trying again…' : left !== null ? `Trying again in ${left}s` : null;

  return (
    <main className="first-run opening">
      <div className="setup-backdrop" aria-hidden="true" />
      <div className="opening-body">
        <div className="opening-mark" data-failed={failed || undefined}>
          <img src={logo} alt="" />
          {failed && <span className="opening-mark-badge"><Icon name="warning" size={13} /></span>}
        </div>
        <AnimatePresence mode="wait" initial={false}>
          {!error ? (
            <motion.div key="loading" className="opening-copy" {...variants(fade)}>
              <h1>Opening Headquartr</h1>
              <p className="opening-status" role="status"><span className="agent-status-spinner" aria-hidden="true" />Loading your workspace…</p>
            </motion.div>
          ) : (
            <motion.div key={unreachable ? 'away' : 'refused'} className="opening-copy" {...variants(fade)}>
              <h1>{unreachable ? 'Headquartr isn’t responding' : 'Headquartr couldn’t open'}</h1>
              <p role="alert">{unreachable
                ? 'Its server on this Mac isn’t answering. It may still be starting up, so it keeps trying by itself.'
                : error.message}</p>
              <div className="opening-actions">
                <Button ref={retryRef} appearance="primary" className="opening-retry" aria-disabled={loading ? true : undefined} onClick={retry}>
                  <Icon name="reload" size={14} />{unreachable ? 'Try again now' : 'Try again'}
                </Button>
                <Button appearance="link" aria-expanded={details} aria-controls={detailsId} onClick={() => setDetails(!details)}>
                  {details ? 'Hide details' : 'Show details'}
                </Button>
              </div>
              {status && <p className="opening-status" role="status">{loading && <span className="agent-status-spinner" aria-hidden="true" />}{status}</p>}
              {details && <pre id={detailsId} className="preview-detail opening-detail">{error.detail}</pre>}
              {unreachable && tries >= HINT_AFTER && (
                <p className="opening-hint">Still not back? Start the server again with <code>npm run dev</code> in the project folder.</p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </main>
  );
}
