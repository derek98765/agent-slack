import type { Transition, Variants } from 'motion/react';

// The motion tokens (DESIGN.md, and --dur-* / --ease-* in theme.css), for the motion library. Subtle and quick:
// nothing over 240ms (a full page coming forward is 280ms), small moves (4–8px), so it confirms or orients and never makes you wait.

export const DUR = { fast: 0.12, base: 0.18, slow: 0.24 } as const;
export const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;
export const EASE_IN = [0.4, 0, 1, 1] as const;

const t = (duration: number, ease: readonly number[] = EASE_OUT): Transition => ({ duration, ease: ease as [number, number, number, number] });

/** For things that move to a new place (reordered rows, a sliding tab underline). */
export const spring: Transition = { type: 'spring', stiffness: 500, damping: 40, mass: 1 };

/** The task lanes' corners (`--r-lg`): given to the motion library as a number, so they stay round while a lane stretches. */
export const LANE_RADIUS = 11;

/** Fade only: content replacing a skeleton, a tab's body. */
export const fade: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: t(DUR.base) },
  exit: { opacity: 0, transition: t(DUR.fast, EASE_IN) },
};

/** The next image in the viewer. Menus, popovers and banners open with CSS instead (`pop-in` in theme.css). */
export const pop: Variants = {
  initial: { opacity: 0, scale: 0.96 },
  animate: { opacity: 1, scale: 1, transition: t(DUR.base) },
  exit: { opacity: 0, scale: 0.98, transition: t(DUR.fast, EASE_IN) },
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

/** How the stage (App.tsx) moves between pages. `page` is for a full page (Create agent, Edit agent): `dir` 1 going
 *  in (the page comes forward: it rises 12px and grows from 98.5% as it fades in, from its top edge; the view behind
 *  shrinks back a little and fades out), -1 coming back (the page sinks back and fades; the view behind comes forward
 *  again). Nothing slides sideways. `fade` is for views side by side (Chat, Projects, Tasks, Activity, Agents). */
export type StageMove = { kind: 'page' | 'fade'; dir: number };

/** A strong ease-out: quick to answer the click, soft to land. */
const EASE_PAGE = [0.23, 1, 0.32, 1] as const;
const PAGE_IN = t(0.28, EASE_PAGE);
const PAGE_OUT = t(0.18, EASE_PAGE);
const FORWARD = { opacity: 0, scale: 0.985, y: 12, originY: 0 };
const BEHIND = { opacity: 0, scale: 0.99, y: 0, originY: 0 };
export const stage: Variants = {
  initial: (m: StageMove) => (m.kind === 'page'
    ? (m.dir > 0 ? { ...FORWARD, zIndex: 2 } : { ...BEHIND, zIndex: 1 })
    : { opacity: 0, y: 6, zIndex: 2 }),
  animate: (m: StageMove) => ({ y: 0, scale: 1, opacity: 1, transition: m?.kind === 'page' ? PAGE_IN : t(DUR.slow) }),
  exit: (m: StageMove) => (m.kind === 'page'
    ? (m.dir > 0 ? { ...BEHIND, zIndex: 1, transition: PAGE_OUT } : { ...FORWARD, y: 8, zIndex: 2, transition: PAGE_OUT })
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

/** First-run setup (FirstRun.tsx) is the one place that moves like a game's character screen: the camera zooms into
 *  the welcome grid and glides between steps. Slower than the rest of the app on purpose, and only here.
 *  Under reduced motion only the fades play. */
const CINEMA = [0.65, 0, 0.35, 1] as const;
export const SCENE = { zoom: 0.75, camera: 0.7, swap: 0.38, ripple: 0.04 } as const;
export const SCENE_ZOOM = 3;
export type SetupView = 'welcome' | 'name' | 'connect' | 'model';

/** On first open, pull back from a tilted grid. The portraits stand forward of the plain tiles.
 *  Keep the camera and the tile depths on one curve so they reach the flat grid together. */
export type WelcomeEntry = 'open' | 'back' | 'reduced';
const PULL_BACK = SCENE.camera + DUR.slow;
const pullBack = t(PULL_BACK, CINEMA);
const closeUp = 'translateY(40%) translateZ(410px) rotateX(24deg) rotateY(-19deg) rotateZ(-7deg)';
const zoomed = `scale(${SCENE_ZOOM})`;

/** Get started lets the tiles drift before zooming in. Back from step 1 reverses that zoom. */
const ZOOM_LAG = 0.3;
export const welcomeGrid: Variants = {
  initial: (entry: WelcomeEntry) => entry === 'back'
    ? { transform: zoomed, opacity: 0 }
    : { transform: closeUp, opacity: 1, transformStyle: 'preserve-3d', pointerEvents: 'none' },
  animate: (entry: WelcomeEntry) => ({
    transform: 'scale(1)', opacity: 1,
    transition: { transform: entry === 'back' ? t(SCENE.zoom, CINEMA) : pullBack, opacity: t(SCENE.swap) },
    transitionEnd: { transformStyle: 'flat', pointerEvents: 'auto' },
  }),
  exit: { transform: zoomed, opacity: 0, transition: {
    transform: { ...t(SCENE.zoom, CINEMA), delay: ZOOM_LAG },
    opacity: { ...t(SCENE.swap, EASE_IN), delay: ZOOM_LAG + SCENE.zoom - SCENE.swap },
  } },
};

/** A tile of the grid, `dx` and `dy` tiles from its centre (`d` away). They ripple in from the centre. As the camera
 *  zooms in they fly away from the centre, each in its own time: `lag` and `pace` (0 to 1, fixed per tile) set when it
 *  leaves and how fast it goes, and `reach` how far: from 0.7 to about 3 tiles per tile from the centre (`SCENE_SPREAD`
 *  times 0.6 to 2.6, squared so most go a fair way and a few fly to the edge of the screen). Back from step 1 brings
 *  them in from there the same way. `o` is the tile's resting opacity. The grid sits above the middle of the screen
 *  (the copy is under it), so `drop` is how many times further its centre is from the bottom edge than from the top:
 *  tiles below the centre go that many times further out, so they leave the screen as the top ones do. */
export const SCENE_SPREAD = 1.2;
export type GridTile = { d: number; dx: number; dy: number; o: number; entry: WelcomeEntry; face: boolean; lag: number; pace: number; reach: number; drop: number };
const spread = ({ dx, dy, reach, drop }: GridTile) => {
  const k = SCENE_SPREAD * (0.6 + 2 * reach * reach);
  // Below the centre: end `drop` times as far from it as a tile above would, counting the tile's own place.
  const ky = dy > 0 ? (1 + k) * drop - 1 : k;
  return `translate(${dx * k * 100}%, ${dy * ky * 100}%)`;
};
/** A tile's own flight: it leaves up to 220ms late and takes 55% to 115% of the zoom. */
const flight = ({ lag, pace }: GridTile): Transition => ({ ...t(SCENE.zoom * (0.55 + 0.6 * pace), CINEMA), delay: 0.22 * lag });
const layered = ({ dx, dy, d, face }: GridTile) => {
  const depth = face ? (d === 1 ? 110 : 20) : -90;
  return `translate(${dx * 26}%, ${dy * 36}%) translateZ(${depth}px)`;
};
export const welcomeTile: Variants = {
  initial: (tile: GridTile) => tile.entry === 'back'
    ? { transform: spread(tile), opacity: tile.o }
    : { transform: tile.entry === 'open' ? layered(tile) : 'none', opacity: 0 },
  animate: (tile: GridTile) => ({
    transform: 'none', opacity: tile.o,
    transition: tile.entry === 'back' ? flight(tile) : {
      transform: pullBack, opacity: { ...t(DUR.slow), delay: tile.d * SCENE.ripple },
    },
  }),
  exit: (tile: GridTile) => tile.entry === 'reduced' ? {} : { transform: spread(tile), transition: flight(tile) },
};

/** Hovering a tile on the welcome grid: the tiles around it move `push` px away from it, less with distance, none from
 *  `reach` tiles away. The tile's own lift and grow, and the timing (`--dur-grid-hover`), are in first-run.css. */
export const GRID_HOVER = { push: 10, reach: 3 } as const;

/** The step screen crossfading with Welcome: it fades in while the grid is still zooming, and out as the grid zooms
 *  back out. */
/** When step 1 starts fading in over Welcome. */
const SCENE_IN = ZOOM_LAG + SCENE.zoom - SCENE.camera / 2 - DUR.fast;
export const sceneFade: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { ...t(SCENE.camera, CINEMA), delay: SCENE_IN } },
  exit: { opacity: 0, transition: t(SCENE.swap, EASE_IN) },
};

/** Let the grid settle, then ease the copy to full opacity as its small lift comes to rest. */
const copyDelay = { open: PULL_BACK + DUR.fast, back: SCENE.zoom * 0.6, reduced: DUR.slow + DUR.base };
export const welcomeCopy: Variants = {
  initial: { opacity: 0, y: 6, visibility: 'hidden' },
  animate: (entry: WelcomeEntry) => ({
    opacity: 1, y: 0, visibility: 'visible',
    transition: {
      default: { ...t(SCENE.swap), delay: copyDelay[entry] },
      opacity: { duration: entry === 'reduced' ? SCENE.swap : 0.6, ease: 'easeInOut', delay: copyDelay[entry] },
    },
  }),
  exit: { opacity: 0, y: 16, transition: t(DUR.base, EASE_IN) },
};

/** Where the camera stands on each step: a steady zoom in on the Manager. */
export const CAMERA = {
  name: { scale: 0.72, y: '0%' },
  connect: { scale: 0.90, y: '0%' },
  model: { scale: 1.08, y: '0%' },
} as const;
export const BACKDROP: Record<SetupView, { scale: number }> = {
  welcome: { scale: 1 }, name: { scale: 1.02 }, connect: { scale: 1.04 }, model: { scale: 1.06 },
};
export const camera: Transition = t(SCENE.camera, CINEMA);
/** Step 1 arriving: as the screen starts fading in over Welcome (`sceneFade`), the Manager grows from a fifth of its
 *  size on a spring that reaches full size in `FIGURE_GROW` and then settles with a small bounce; right as it reaches
 *  full size, its speech bubble pops and the words fade in one by one. Only on arrival: between steps the camera just glides (`figureFade`). */
const FIGURE_GROW = 0.6;
const BUBBLE_LAG = SCENE_IN + FIGURE_GROW;
export const figureEnter = { opacity: 0, scale: 0.2, y: '0%' } as const;
export const figureArrive: Transition = { type: 'spring', visualDuration: FIGURE_GROW, bounce: 0.3, delay: SCENE_IN, opacity: { ...t(DUR.slow), delay: SCENE_IN } };
export const figureExit = { opacity: 0, transition: t(SCENE.swap, EASE_IN) } as const;
export const figureFade: Transition = { ...camera, opacity: t(SCENE.swap) };

/** A half-turn swaps the two Managers. Project the same circle onto the stage and into depth,
 *  viewed slightly off-centre so the second Manager is visible to the left at rest. */
export function managerPose(turn: number, zoom: number) {
  const angle = turn * Math.PI;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const x = 16 * (cos - 1) - 21 * sin;
  const depth = cos + (16 / 21) * sin;
  // Fade out at the back of the turn as the two figures cross.
  const opacity = Math.max(0, Math.min(1, 0.76 + depth * 0.46, (depth + 1.22) * 1.4));
  // On a tight close-up, raise the rear face above the shoulder. If it would go offstage,
  // move it inward and give the front portrait half that shift to keep the faces apart.
  const drop = 6 - Math.max(0, zoom - CAMERA.name.scale) * 9;
  const inset = `max(0px, 32% - var(--stage-w) * ${0.31 / zoom})`;
  const offset = `calc(${x}% + ${inset} * ${0.75 - depth * 0.25})`;
  // Keep the distant figure at its opening size as the camera moves in on the selected one.
  const rearScale = 0.6 * Math.min(1, CAMERA.name.scale / zoom);
  const scale = 1 - (1 - depth) * (1 - rearScale) / 2;
  return {
    transform: `translate(${offset}, ${(1 - depth) * drop}%) scale(${scale})`,
    opacity, zIndex: depth > 0 ? 1 : 0,
  };
}

/** The speech bubble pops from its tail, then its words fade in one after another in reading order: left to right,
 *  then the next line (`bubbleWord`). `custom` is whether the Manager is only now arriving (wait for it) or the camera is moving to a
 *  new step (wait for that). */
export const bubble: Variants = {
  initial: { opacity: 0, scale: 0.5, rotate: -6 },
  animate: (arriving: boolean) => {
    const delay = arriving ? BUBBLE_LAG : SCENE.camera * 0.55;
    return {
      opacity: 1, scale: 1, rotate: 0,
      transition: { type: 'spring', stiffness: 420, damping: 19, delay, opacity: { ...t(DUR.base), delay }, delayChildren: delay + DUR.fast, staggerChildren: 0.08 },
    };
  },
  exit: { opacity: 0, scale: 0.85, transition: t(DUR.fast, EASE_IN) },
};
export const bubbleWord: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: t(0.6, CINEMA) },
};

/** A step's panel: the old one fades out, the new one fades in and rises a little, its rows one after another. */
export const setupPanel: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { ...t(SCENE.swap), staggerChildren: SCENE.ripple, delayChildren: DUR.fast } },
  exit: { opacity: 0, transition: t(DUR.base, EASE_IN) },
};
export const setupRow: Variants = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0, transition: t(SCENE.swap) },
};

/** The proposed first run (/demo.html, demo/v2): the Manager greets you from the centre, then moves to the left as
 *  the first step fades in on the right. The camera keeps pulling back: the Manager is clearly smaller at every step,
 *  and the backdrop follows. */
export type SetupViewV2 = 'welcome' | 'greeting' | 'connect' | 'customize';
export const CAMERA_V2 = {
  greeting: { scale: 0.84, y: '0%' },
  connect: { scale: 0.71, y: '0%' },
  /** Small enough for the whole body: lifted so the shoes and the floor show, and the bubble clears the step meter. */
  customize: { scale: 0.58, y: '-4%' },
} as const;
/** Welcome and the greeting are on the plain page; the steps' glow fades in on Next. */
export const BACKDROP_V2: Record<SetupViewV2, { scale: number; opacity: number }> = {
  welcome: { scale: 1.06, opacity: 0 }, greeting: { scale: 1.04, opacity: 0 }, connect: { scale: 1.02, opacity: 1 }, customize: { scale: 1, opacity: 1 },
};
/** The right column's first arrival waits until the Manager is most of the way to the left. */
export const setupPanelAfterMove: Variants = {
  ...setupPanel,
  animate: { opacity: 1, y: 0, transition: { ...t(SCENE.swap), delay: SCENE.camera * 0.6, staggerChildren: SCENE.ripple * 2, delayChildren: SCENE.camera * 0.6 + DUR.fast } },
};
/** Step 1's Model field unfolds under the options once the selected one is connected. */
export const fieldUnfold: Variants = {
  initial: { height: 0, opacity: 0 },
  animate: { height: 'auto', opacity: 1, transition: t(DUR.slow) },
  exit: { height: 0, opacity: 0, transition: t(DUR.base, EASE_IN) },
};
/** The tile wall (demo/v2/TileWall.tsx): Welcome's grid grows and bends into an arc around the Manager. Sizes are px in
 *  a 1920 × 1080 window; `size` is a tile's scale there (of 150px). `agent` is a featured agent's. Once bent it turns around the
 *  Manager, a column every `turn` seconds, while a swell runs through it, slowly and without end. */
export const WALL = {
  eye: 900, radius: 960, back: 420, pitch: 133, size: 0.8, drop: 10, agent: 0.85,
  turn: 9, swell: { by: 30, every: 11 },
} as const;
export const wallBend: Transition = t(SCENE.zoom * 2, CINEMA);
export const wallFade: Transition = t(SCENE.swap);
/** Next: the wall sweeps on to the left with the Manager, by `columns`, and pulls back as it fades. Back is the reverse. */
export const WALL_LEAVE = { columns: 3.4, scale: 0.88 } as const;
export const wallLeave: Transition = t(SCENE.camera * 1.3, CINEMA);
export const wallOpen: Transition = pullBack;
export const WALL_RIPPLE = { step: SCENE.ripple, each: DUR.slow } as const;
/** The wall's featured agents, in ms: the first one fades in as the bubble starts to show, also coming back from step 1,
 *  and the others at random within `spread`. Each stays for a random time in `stay` (its fade in included), fades
 *  back, and after a random `gap` another takes its turn. No two leave within `apart` of each other, so they never
 *  change together. */
export const AGENT_LOOP = {
  arriving: BUBBLE_LAG * 1000, returning: SCENE.camera * 0.55 * 1000, spread: 2800, stay: [2200, 5600], gap: [100, 900], apart: 420,
} as const;
/** Slow and soft on the way in, quicker on the way out. */
export const agentIn: Transition = t(1.1, [0.37, 0, 0.3, 1]);
export const agentOut: Transition = t(0.4, [0.45, 0, 0.55, 1]);
/** Welcome's opening close-up (`closeUp`), `k` of the way in. */
export const WALL_CLOSE_UP = (k: number) =>
  `translateY(${100 * k}px) translateZ(${410 * k}px) rotateX(${24 * k}deg) rotateY(${-19 * k}deg) rotateZ(${-7 * k}deg)`;
/** The greeting's screen has no fade of its own, so the wall shows through it: its parts arrive one by one. */
export const greetingScene: Variants = { initial: { opacity: 1 }, animate: { opacity: 1 }, exit: { opacity: 0, transition: t(SCENE.swap, EASE_IN) } };
