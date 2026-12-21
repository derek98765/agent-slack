import { Fragment, useRef, useState, type CSSProperties } from 'react';
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion, useTransform, type MotionValue } from 'motion/react';
import gloriaIdle1 from '../images/onboarding/gloria-tsui-idle1.mp4';
import gloriaIdle2 from '../images/onboarding/gloria-tsui-idle2.mp4';
import oscarIdle1 from '../images/onboarding/oscar-yip-idle1.mp4';
import oscarIdle2 from '../images/onboarding/oscar-yip-idle2.mp4';
import { portraitUrl } from '../portraits.ts';
import { bubble, bubbleWord, CAMERA, camera, figureArrive, figureEnter, figureExit, figureFade, managerPose, type SetupView } from '../motion.ts';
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

/** Both figures ride the same turn, half a circle apart. Keep the artwork's size correction
 *  inside the moving layer so the taller and shorter portraits follow exactly the same path.
 *  `rear` (0 to 1) can hide the one standing behind; without it both always show. */
export function ManagerFigure({ index, turn, zoom, active, rear }: {
  index: number; turn: MotionValue<number>; zoom: MotionValue<number>; active: boolean; rear?: MotionValue<number>;
}) {
  const look = MANAGER_PORTRAITS[index];
  const url = portraitUrl(look.id);
  const pose = useTransform(() => managerPose(turn.get() - index, zoom.get()));
  const transform = useTransform(pose, (p) => p.transform);
  const opacity = useTransform(() => { const p = pose.get(); return p.zIndex || !rear ? p.opacity : p.opacity * rear.get(); });
  const zIndex = useTransform(pose, (p) => p.zIndex);
  if (!url) return null;
  return <motion.div className="setup-orbit" style={{ transform, opacity, zIndex }} aria-hidden={!active}>
    <div className="setup-portrait" style={{ '--look-scale': look.scale, '--look-video-scale': look.videoScale, '--look-drop': `${look.drop * 100}%` } as CSSProperties}>
      <img src={url} alt={active ? `Your Manager, ${look.name}` : ''} />
      <OnboardingIdleVideo clips={look.clips} />
    </div>
  </motion.div>;
}

/** What the Manager says: plain text, and words it stresses (`mark`), which get a marker swipe. */
export type Line = (string | { mark: string })[];

/** A line as the words that fade in one by one, in reading order: each plain word on its own, a stressed phrase as one
 *  piece. */
export function Words({ line }: { line: Line }) {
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
  const i = Math.max(0, MANAGER_PORTRAITS.findIndex((p) => p.id === portrait));
  const turn = useMotionValue(i);
  const reduced = useReducedMotion();
  const go = (direction: number) => {
    const next = 1 - i;
    // A second click before halfway returns to the nearest resting place instead of queuing another spin.
    const nearest = Math.round(turn.get());
    const target = Math.abs(nearest % 2) === next ? nearest : nearest + direction;
    if (reduced) turn.jump(target);
    else animate(turn, target, camera);
    onPortrait(MANAGER_PORTRAITS[next].id);
  };
  /** Until the Manager has grown in, it moves on its arrival spring; after that, on the camera. */
  const [arrived, setArrived] = useState(false);
  const stageCamera = { initial: figureEnter, animate: { opacity: 1, ...CAMERA[step] }, exit: figureExit, transition: arrived ? figureFade : figureArrive };
  const overlayScale = useMotionValue<number>(figureEnter.scale);
  const bubbleScale = useTransform(overlayScale, (scale) => CAMERA.connect.scale / scale);
  return (
    <div className="setup-stage">
      {/* The stills and videos have a neutral ground around 251/255. Key out that ground on
          each frame. The warm white shirt has less green and blue, so it stays opaque. */}
      <svg width="0" height="0" aria-hidden>
        <filter id="setup-cutout" colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
          <feColorMatrix values="1 0 0 0 0
                                 0 1 0 0 0
                                 0 0 1 0 0
                                 0 -30 -21 49.8 0" />
        </filter>
      </svg>
      <motion.div className="setup-figure setup-art" {...stageCamera} onAnimationComplete={() => setArrived(true)}>
        <div className="setup-cast">
          {MANAGER_PORTRAITS.map((look, index) =>
            <ManagerFigure key={look.id} index={index} turn={turn} zoom={overlayScale} active={index === i} />)}
        </div>
      </motion.div>
      <motion.div className="setup-figure setup-over" {...stageCamera} style={{ scale: overlayScale }}>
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
