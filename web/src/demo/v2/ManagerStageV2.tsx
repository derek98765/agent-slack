import { useEffect, useState } from 'react';
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import Icon from '../../components/Icon.tsx';
import { MANAGER_PORTRAITS, ManagerFigure, Words, type Line } from '../../components/ManagerPortrait.tsx';
import { IconButton } from '../../components/ui/Controls.tsx';
import { bubble, camera, CAMERA_V2, fade, figureArrive, figureEnter, figureExit, figureFade, variants, type SetupViewV2 } from '../../motion.ts';

/** ManagerStage for the proposed flow: the Manager greets from the centre of the window, then moves to the left column.
 *  The other look and its arrows only join on the last step, where it can be picked. */
export default function ManagerStageV2({ step, portrait, line, onPortrait }: {
  step: Exclude<SetupViewV2, 'welcome'>; portrait: string | null; line: Line; onPortrait: (id: string) => void;
}) {
  const reduced = useReducedMotion();
  const i = Math.max(0, MANAGER_PORTRAITS.findIndex((p) => p.id === portrait));
  const turn = useMotionValue(i);
  const centre = step === 'greeting' ? 1 : 0;
  const both = step === 'customize' ? 1 : 0;
  /** 1 in the middle of the window, 0 in the left column (`--shift` in first-run-v2.css). */
  const shift = useMotionValue(centre);
  const rear = useMotionValue(both);
  useEffect(() => {
    if (reduced) { shift.jump(centre); rear.jump(both); return; }
    const moves = [animate(shift, centre, camera), animate(rear, both, camera)];
    return () => moves.forEach((move) => move.stop());
  }, [centre, both, reduced, shift, rear]);

  const go = (direction: number) => {
    const next = 1 - i;
    const nearest = Math.round(turn.get());
    const target = Math.abs(nearest % 2) === next ? nearest : nearest + direction;
    if (reduced) turn.jump(target); else animate(turn, target, camera);
    onPortrait(MANAGER_PORTRAITS[next].id);
  };

  // The arrival spring only plays on the first step shown. Moving on before it ends hands over to the camera.
  const [first] = useState(step);
  const [arrived, setArrived] = useState(false);
  const arriving = !arrived && step === first;
  useEffect(() => { if (step !== first) setArrived(true); }, [step, first]);
  const stageCamera = { initial: figureEnter, animate: { opacity: 1, ...CAMERA_V2[step] }, exit: figureExit, transition: arriving ? figureArrive : figureFade };
  const zoom = useMotionValue<number>(figureEnter.scale);
  const bubbleScale = useTransform(zoom, (scale) => 1 / scale);

  return (
    <motion.div className="setup-stage v2" data-step={step} style={{ '--shift': shift } as Record<string, unknown>}>
      {/* Keys out the portraits' near-white ground, as in ManagerStage. */}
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
            <ManagerFigure key={look.id} index={index} turn={turn} zoom={zoom} active={index === i} rear={rear} />)}
        </div>
      </motion.div>
      <motion.div className="setup-figure setup-over" {...stageCamera} style={{ scale: zoom }}>
        <AnimatePresence mode="wait">
          <motion.div key={step} className="setup-bubble-anchor" data-step={step} style={{ scale: bubbleScale }}>
            <motion.p className="setup-bubble" custom={arriving} variants={bubble} initial="initial" animate="animate" exit="exit">
              <Words line={line} />
              <svg className="setup-bubble-tail" width="26" height="22" viewBox="0 0 26 22" aria-hidden>
                <path d="M3 0 C 5 9 3 15 0 21 C 9 17 17 10 21 0" />
              </svg>
            </motion.p>
          </motion.div>
        </AnimatePresence>
        <AnimatePresence>
          {step === 'customize' && <motion.div className="setup-looks" {...variants(fade)} style={{ '--unzoom': bubbleScale } as Record<string, unknown>}>
            <IconButton appearance="plain" type="button" className="setup-look previous" aria-label="Previous look" data-tip="Previous look" onClick={() => go(-1)}><Icon name="chevron-left" size={18} /></IconButton>
            <IconButton appearance="plain" type="button" className="setup-look next" aria-label="Next look" data-tip="Next look" onClick={() => go(1)}><Icon name="chevron-right" size={18} /></IconButton>
          </motion.div>}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}
