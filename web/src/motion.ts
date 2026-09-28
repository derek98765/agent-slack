import type { Transition, Variants } from 'motion/react';

// The motion tokens (DESIGN.md, and --dur-* / --ease-* in theme.css), for the motion library. Subtle and quick:
// nothing over 240ms, small moves (4–8px), so it confirms or orients and never makes you wait.

export const DUR = { fast: 0.12, base: 0.18, slow: 0.24 } as const;
export const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;
export const EASE_IN = [0.4, 0, 1, 1] as const;

const t = (duration: number, ease: readonly number[] = EASE_OUT): Transition => ({ duration, ease: ease as [number, number, number, number] });

/** For things that move to a new place (reordered rows, a sliding tab underline). */
export const spring: Transition = { type: 'spring', stiffness: 500, damping: 40, mass: 1 };

/** Fade only: content replacing a skeleton, a tab's body. */
export const fade: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: t(DUR.base) },
  exit: { opacity: 0, transition: t(DUR.fast, EASE_IN) },
};

/** Menus and popovers: grow a little from where they open. */
export const pop: Variants = {
  initial: { opacity: 0, scale: 0.96 },
  animate: { opacity: 1, scale: 1, transition: t(DUR.base) },
  exit: { opacity: 0, scale: 0.98, transition: t(DUR.fast, EASE_IN) },
};

/** A popover that opens above its anchor (composer's emoji, link and mode popovers). */
export const popUp: Variants = {
  initial: { opacity: 0, y: 4, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: t(DUR.base) },
  exit: { opacity: 0, y: 2, transition: t(DUR.fast, EASE_IN) },
};

/** A popover that opens below its anchor. */
export const popDown: Variants = {
  initial: { opacity: 0, y: -4, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: t(DUR.base) },
  exit: { opacity: 0, y: -2, transition: t(DUR.fast, EASE_IN) },
};

/** Modal box: scale in with the backdrop's fade. */
export const modal: Variants = {
  initial: { opacity: 0, scale: 0.96, y: 8 },
  animate: { opacity: 1, scale: 1, y: 0, transition: t(DUR.slow) },
  exit: { opacity: 0, scale: 0.98, y: 4, transition: t(DUR.fast, EASE_IN) },
};

/** New rows, a page's body arriving. */
export const slideUp: Variants = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: t(DUR.slow) },
  exit: { opacity: 0, transition: t(DUR.fast, EASE_IN) },
};

/** Side panels that come in from the right edge (file viewer, task detail). */
export const slideRight: Variants = {
  initial: { x: 24, opacity: 0 },
  animate: { x: 0, opacity: 1, transition: t(DUR.slow) },
  exit: { x: 24, opacity: 0, transition: t(DUR.base, EASE_IN) },
};

/** The "Copied" toast at the bottom: rises a little and fades. */
export const toast: Variants = {
  initial: { opacity: 0, y: 8, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: t(DUR.base) },
  exit: { opacity: 0, y: 4, transition: t(DUR.base, EASE_IN) },
};

/** Banners dropping in from the top. */
export const dropDown: Variants = {
  initial: { opacity: 0, y: -12 },
  animate: { opacity: 1, y: 0, transition: t(DUR.slow) },
  exit: { opacity: 0, y: -8, transition: t(DUR.base, EASE_IN) },
};

/** How the stage (App.tsx) moves between pages. `swipe` is for a full page (Create agent, Edit agent): `dir` 1 going
 *  in (the page slides in from the right while fading in; the view behind stays put and fades out), -1 coming back
 *  (the page slides back out to the right while fading out; the view fades back in). `fade` is for views side by side
 *  (Chat, Tasks, Activity, Agents). */
export type StageMove = { kind: 'swipe' | 'fade'; dir: number };

const SWIPE = t(0.3, [0.22, 1, 0.36, 1]);
const SWIPE_OUT = t(0.22, [0.4, 0, 0.6, 1]);
const SWIPE_X = '28%';
export const stage: Variants = {
  initial: (m: StageMove) => (m.kind === 'swipe'
    ? (m.dir > 0 ? { x: SWIPE_X, opacity: 0, zIndex: 2 } : { x: 0, opacity: 0, zIndex: 1 })
    : { x: 0, opacity: 0, y: 6, zIndex: 2 }),
  animate: (m: StageMove) => ({ x: 0, y: 0, opacity: 1, transition: m?.kind === 'swipe' ? SWIPE : t(DUR.slow) }),
  exit: (m: StageMove) => (m.kind === 'swipe'
    ? (m.dir > 0 ? { opacity: 0, zIndex: 1, transition: SWIPE_OUT } : { x: SWIPE_X, opacity: 0, zIndex: 2, transition: SWIPE_OUT })
    : { opacity: 0, zIndex: 1, transition: t(DUR.fast, EASE_IN) }),
};

/** A list's first batch: each of the first `cap` items comes in 30ms after the one before. */
export const STAGGER_CAP = 8;
export const staggerDelay = (i: number) => (i < STAGGER_CAP ? i * 0.03 : 0);
export const listItem: Variants = {
  initial: { opacity: 0, y: 4 },
  animate: (i: number = 0) => ({ opacity: 1, y: 0, transition: { ...t(DUR.base), delay: staggerDelay(i) } }),
  exit: { opacity: 0, transition: t(DUR.fast, EASE_IN) },
};

/** Spread onto a motion element to use one of the variant sets above. */
export const variants = (v: Variants) => ({ variants: v, initial: 'initial', animate: 'animate', exit: 'exit' }) as const;
