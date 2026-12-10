import { Fragment, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import gloriaIdle1 from '../images/onboarding/gloria-tsui-idle1.mp4';
import gloriaIdle2 from '../images/onboarding/gloria-tsui-idle2.mp4';
import oscarIdle1 from '../images/onboarding/oscar-yip-idle1.mp4';
import oscarIdle2 from '../images/onboarding/oscar-yip-idle2.mp4';
import { portraitUrl } from '../portraits.ts';
import { bubble, bubbleWord, CAMERA, figureArrive, figureEnter, figureExit, figureFade, figureSwap, type SetupView } from '../motion.ts';
import Icon from './Icon.tsx';
import { IconButton } from './ui/Controls.tsx';

/** The looks a new Manager picks from, in order, each with the name it suggests. The first is the default. `scale`
 *  and `drop` (a share of the image's height to move it down) even out how each figure is drawn in its image, so
 *  they stand the same size and height on the setup screen. */
export const MANAGER_PORTRAITS = [
  { id: 'oscar-yip.webp', name: 'Oscar', scale: 1, videoScale: 0.95, drop: 0, clips: [oscarIdle1, oscarIdle2] },
  { id: 'gloria-tsui.webp', name: 'Gloria', scale: 0.84, videoScale: 1, drop: 0.03, clips: [gloriaIdle1, gloriaIdle2] },
] as const;

function OnboardingIdleVideo({ clips }: { clips: readonly [string, string] }) {
  const reduced = useReducedMotion();
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const [visibleClip, setVisibleClip] = useState<number | null>(null);

  if (reduced) return null;

  return clips.map((src, index) => <video key={src}
    ref={(video) => { videos.current[index] = video; }}
    src={src} muted playsInline autoPlay={index === 0} preload="auto" aria-hidden="true"
    data-playing={visibleClip === index || undefined}
    onPlaying={() => setVisibleClip(index)}
    onEnded={() => {
      const next = videos.current[1 - index];
      if (!next) return;
      next.currentTime = 0;
      void next.play().catch(() => setVisibleClip(null));
    }}
    onError={() => setVisibleClip((current) => current === index ? null : current)}
  />);
}

/** Setup's Manager, standing on the left like a game's character screen: its whole portrait, cut off by the bottom
 *  of the window, and a speech bubble whose tail points at its head. The camera moves to each step's spot (`CAMERA`).
 *  On every step, arrows on each side try another look. */
/** What the Manager says: plain text, and words it stresses (`mark`), which get a marker swipe. */
export type Line = (string | { mark: string })[];

/** A line as the words that fade in one by one, in reading order: each plain word on its own, a stressed phrase as one
 *  piece. */
function Words({ line }: { line: Line }) {
  const tokens = line.flatMap((part) => (typeof part === 'string'
    ? part.split(/(\s+)/).filter(Boolean).map((text) => ({ text, mark: false }))
    : [{ text: part.mark, mark: true }]));
  return tokens.map((token, k) => (/^\s+$/.test(token.text)
    ? <Fragment key={k}>{token.text}</Fragment>
    : <motion.span key={k} variants={bubbleWord}>
      {token.mark ? <mark className="setup-mark">{token.text}</mark> : token.text}
    </motion.span>));
}

export default function ManagerStage({ step, portrait, line, onPortrait }: {
  step: Exclude<SetupView, 'welcome'>;
  portrait: string | null;
  line: Line;
  onPortrait: (id: string) => void;
}) {
  const [dir, setDir] = useState(1);
  const n = MANAGER_PORTRAITS.length;
  const i = Math.max(0, MANAGER_PORTRAITS.findIndex((p) => p.id === portrait));
  const look = MANAGER_PORTRAITS[i];
  const url = portraitUrl(look.id);
  const go = (d: number) => { setDir(d); onPortrait(MANAGER_PORTRAITS[(i + d + n) % n].id); };
  /** Until the Manager has grown in, it moves on its arrival spring; after that, on the camera. */
  const [arrived, setArrived] = useState(false);
  const camera = { initial: figureEnter, animate: { opacity: 1, ...CAMERA[step] }, exit: figureExit, transition: arrived ? figureFade : figureArrive };
  const overlayScale = useMotionValue<number>(figureEnter.scale);
  const bubbleScale = useTransform(overlayScale, (scale) => CAMERA.connect.scale / scale);
  return (
    <div className="setup-stage">
      {/* Two layers moved by the same camera: the portrait, multiplied into the backdrop so its white ground drops
          away, and over it what must stay solid (the bubble, the arrows). */}
      <motion.div className="setup-figure setup-art" {...camera} onAnimationComplete={() => setArrived(true)}>
        <AnimatePresence initial={false} custom={dir}>
          {url && <motion.div key={look.id} custom={dir} variants={figureSwap} initial="initial" animate="animate" exit="exit"
            style={{ '--look-scale': look.scale, '--look-video-scale': look.videoScale, '--look-drop': `${look.drop * 100}%` } as CSSProperties}>
            <img src={url} alt={`Your Manager, look ${i + 1} of ${n}`} />
            <OnboardingIdleVideo clips={look.clips} />
          </motion.div>}
        </AnimatePresence>
      </motion.div>
      <motion.div className="setup-figure setup-over" {...camera} style={{ scale: overlayScale }}>
        <motion.div className="setup-bubble-anchor" style={{ scale: bubbleScale }}>
          <AnimatePresence mode="wait">
            <motion.p key={step} className="setup-bubble" data-step={step} custom={!arrived} variants={bubble} initial="initial" animate="animate" exit="exit">
              <Words line={line} />
              <svg className="setup-bubble-tail" width="26" height="22" viewBox="0 0 26 22" aria-hidden>
                <path d="M3 0 C 5 9 3 15 0 21 C 9 17 17 10 21 0" />
              </svg>
            </motion.p>
          </AnimatePresence>
        </motion.div>
        <div className="setup-looks">
          <IconButton appearance="plain" type="button" className="setup-look previous" aria-label="Previous look" data-tip="Previous look" onClick={() => go(-1)}><Icon name="chevron-left" size={18} /></IconButton>
          <IconButton appearance="plain" type="button" className="setup-look next" aria-label="Next look" data-tip="Next look" onClick={() => go(1)}><Icon name="chevron-right" size={18} /></IconButton>
        </div>
      </motion.div>
    </div>
  );
}
