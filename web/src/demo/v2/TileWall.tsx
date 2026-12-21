import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react';
import { animate, motion, motionValue, useAnimationFrame, useMotionValue, useReducedMotion } from 'motion/react';
import { BUILT_IN_TEMPLATES } from 'shared';
import { AGENT_SETS, GRID_HOVER, WALL_CLOSE_UP, WALL_RIPPLE, agentPop, agentSink, wallBend, wallFade, wallOpen, type SetupViewV2 } from '../../motion.ts';
import { portraitUrl } from '../../portraits.ts';
import { buildTiles, cellId, perspective, placeAgent, placesFor, placeTile, type Cell, type View } from './wall.ts';

/** Welcome's faces, by column and row from the grid's middle. */
const TILES = buildTiles({
  '-2,-1': 'chris-wong.webp', '0,-1': 'van-chow.webp', '2,-1': 'oscar-yip.webp',
  '-3,0': 'neville-yiu.webp', '-1,0': 'gwen-ho.webp', '1,0': 'derek-fung.webp', '3,0': 'gloria-tsui.webp',
  '-2,1': 'venus-lau-1.webp', '0,1': 'felix-wong.webp', '2,1': 'keung-mak.webp',
});
/** The agents the greeting features, one set at a time. */
const SETS = [
  ['design-engineer', 'visual-designer', 'bug-fixer', 'ppt-designer'],
  ['qa-reviewer', '2d-artist', 'video-animator', '3d-artist'],
];
const PER_SET = SETS[0].length;
const AGENTS = SETS.flat().map((id) => BUILT_IN_TEMPLATES.find((template) => template.id === id)!);
const COLS = 7;

/** Hovering a tile on Welcome: the tiles around it step away from it, less with distance, as in FirstRun's grid. */
function hoverMove([c, r]: Cell, lifted: Cell | null): CSSProperties {
  if (!lifted) return {};
  const dx = c - lifted[0], dy = r - lifted[1], d = Math.hypot(dx, dy);
  const push = d ? (GRID_HOVER.push / 0.75) * Math.max(0, 1 - (d - 1) / (GRID_HOVER.reach - 1)) : 0;
  return push ? { translate: `${(dx / d) * push}% ${(dy / d) * push}%` } : {};
}

/** Welcome's grid and the greeting's background, as one set of tiles that stays mounted: Get started grows the grid and
 *  bends it around the Manager, where it keeps drifting slowly while sets of agents pop out of it in turn; Back flattens
 *  it again. Only a picture on both. `slot` is the space Welcome keeps for the grid. */
export default function TileWall({ view, slot }: { view: SetupViewV2; slot: RefObject<HTMLDivElement | null> }) {
  const reduced = useReducedMotion();
  const welcome = view === 'welcome';
  const shown = welcome || view === 'greeting';
  const root = useRef<HTMLDivElement>(null);
  const camera = useRef<HTMLDivElement>(null);
  const tiles = useRef<(HTMLDivElement | null)[]>([]);
  const size = useRef<View>({ width: window.innerWidth, height: window.innerHeight, tile: 75, gap: 11, centre: -90 });
  const bend = useMotionValue(welcome ? 0 : 1);
  const open = useMotionValue(welcome && !reduced ? 0 : 1);
  /** How far each agent has popped out, and where. */
  const agents = useRef<(HTMLDivElement | null)[]>([]);
  const [pops] = useState(() => AGENTS.map(() => motionValue(0)));
  const cells = useRef<Cell[]>(AGENTS.map(() => [0, 0]));
  const clock = useRef({ drift: 0, since: 0 });
  const drawn = useRef('');
  const [settled, setSettled] = useState(false);
  const [lifted, setLifted] = useState<Cell | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const grid = slot.current;
      size.current = { ...size.current, width: window.innerWidth, height: window.innerHeight,
        ...(grid && { gap: parseFloat(getComputedStyle(grid).columnGap), centre: grid.offsetTop + grid.offsetHeight / 2 - window.innerHeight / 2 }) };
      if (grid) size.current.tile = (grid.offsetWidth - size.current.gap * (COLS - 1)) / COLS;
    };
    measure();
    // Fonts and wrapping can move the grid after the first layout.
    const watch = new ResizeObserver(measure);
    watch.observe(document.documentElement);
    if (slot.current) { watch.observe(slot.current); if (slot.current.parentElement) for (const el of slot.current.parentElement.children) watch.observe(el); }
    return () => watch.disconnect();
  }, [welcome, slot]);

  useEffect(() => {
    if (open.get() === 1) { setSettled(true); return; }
    const move = animate(open, 1, wallOpen);
    void move.then(() => setSettled(true));
    return () => move.stop();
  }, [open]);

  useEffect(() => {
    const to = welcome ? 0 : 1;
    if (reduced) { bend.jump(to); return; }
    // Leaving during Welcome's opening: finish the opening on the way.
    if (to) animate(open, 1, wallOpen);
    const move = animate(bend, to, wallBend);
    return () => move.stop();
  }, [welcome, reduced, bend, open]);

  // One set of agents pops up, stays a while and sinks back, then the next does, in other places. Under reduced motion the
  // first set stays.
  const greeting = view === 'greeting';
  const [arriving] = useState(() => ({ current: true }));
  useEffect(() => { if (welcome) arriving.current = true; }, [welcome, arriving]);
  useEffect(() => {
    if (!greeting) return;
    let timer = 0;
    const each = (set: number, move: (agent: number, k: number) => void) => {
      for (let k = 0; k < PER_SET; k++) move((set % SETS.length) * PER_SET + k, k);
    };
    const show = (set: number) => {
      const places = placesFor(set, size.current);
      each(set, (agent, k) => {
        cells.current[agent] = places[k];
        if (reduced) pops[agent].jump(1); else animate(pops[agent], 1, agentPop(k));
      });
      if (!reduced) timer = window.setTimeout(() => {
        each(set, (agent, k) => { animate(pops[agent], 0, agentSink(k)); });
        timer = window.setTimeout(() => show(set + 1), AGENT_SETS.between);
      }, AGENT_SETS.stay);
    };
    timer = window.setTimeout(() => show(0), reduced ? 0 : arriving.current ? AGENT_SETS.arriving : AGENT_SETS.returning);
    arriving.current = false;
    return () => {
      window.clearTimeout(timer);
      for (const pop of pops) if (reduced) pop.jump(0); else animate(pop, 0, agentSink(0));
    };
  }, [greeting, reduced, pops, arriving]);

  const plan = useMemo(() => TILES.map((tile) => {
    const url = portraitUrl(tile.portrait);
    return { tile, face: url ? { backgroundImage: `url("${url}")` } : null };
  }), []);

  useAnimationFrame((_, delta) => {
    if (!root.current || !camera.current) return;
    const v = size.current, b = bend.get(), o = open.get(), c = clock.current;
    c.since += delta / 1000;
    if (shown && !reduced) c.drift = b ? c.drift + Math.min(delta, 50) / 1000 : 0;
    const now = [v.width, v.height, v.tile, v.centre, b, o, c.drift, Math.min(c.since, 1), ...pops.map((pop) => pop.get())].join();
    if (now === drawn.current) return;
    drawn.current = now;
    root.current.style.perspective = `${perspective(v, b)}px`;
    camera.current.style.transformOrigin = `0 ${v.centre}px`;
    camera.current.style.transform = o < 1 ? WALL_CLOSE_UP(1 - o) : 'none';
    // A featured agent's own tile leaves the wall with it, and the one under its name makes room.
    const away = new Map<string, number>();
    AGENTS.forEach((agent, i) => {
      const el = agents.current[i], pop = pops[i].get(), cell = cells.current[i];
      if (!el) return;
      el.style.visibility = pop > 0.01 ? 'visible' : 'hidden';
      if (pop <= 0.01) return;
      const at = placeAgent(cell, v, b, c.drift, pop);
      el.style.transform = at.transform;
      el.style.opacity = at.opacity.toFixed(3);
      away.set(cellId(cell), Math.min(1, pop));
      away.set(cellId([cell[0], cell[1] + 1]), Math.min(1, pop) * 0.8);
    });
    plan.forEach(({ tile }, i) => {
      const el = tiles.current[i];
      if (!el) return;
      const { transform, opacity } = placeTile(tile, v, b, o, c.drift);
      const arrived = reduced ? 1 : Math.min(1, Math.max(0, (c.since - Math.hypot(...tile.cell) * WALL_RIPPLE.step) / WALL_RIPPLE.each));
      el.style.transform = transform;
      el.style.opacity = (opacity * arrived * (1 - (away.get(tile.key) ?? 0))).toFixed(3);
      el.style.visibility = opacity < 0.004 ? 'hidden' : 'visible';
    });
  });

  const enter = (cell: Cell) => (e: PointerEvent) => { if (e.pointerType === 'mouse') setLifted(cell); };
  // Under reduced motion the grid and the wall crossfade instead of one becoming the other.
  return <motion.div key={reduced ? String(welcome) : 'wall'} ref={root} className="v2-wall" aria-hidden data-view={view} data-hover={(welcome && settled) || undefined}
    initial={{ opacity: reduced ? 0 : 1 }} animate={{ opacity: shown ? 1 : 0 }} transition={wallFade} onPointerLeave={() => setLifted(null)}>
    <div ref={camera} className="v2-wall-camera">
      {plan.map(({ tile, face }, i) => <div key={tile.key} ref={(el) => { tiles.current[i] = el; }} className="v2-tile" data-tint={tile.tint}>
        <div className="v2-tile-body" data-face={!!face || undefined} data-lifted={(welcome && lifted === tile.cell) || undefined} data-still={reduced || undefined}
          onPointerEnter={enter(tile.cell)} style={welcome && !reduced ? hoverMove(tile.cell, lifted) : undefined}>
          {face && <span className="v2-tile-face" style={face} />}
        </div>
      </div>)}
      {AGENTS.map(({ id, name, portrait }, i) => <div key={id} ref={(el) => { agents.current[i] = el; }} className="v2-tile v2-agent" data-tint={i % 3}>
        <div className="v2-tile-body"><span className="v2-tile-face" style={{ backgroundImage: `url("${portraitUrl(portrait)}")` }} /></div>
        <span className="v2-agent-name">{name}</span>
      </div>)}
    </div>
  </motion.div>;
}
