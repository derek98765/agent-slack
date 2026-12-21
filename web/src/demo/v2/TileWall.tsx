import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react';
import { animate, motion, motionValue, useAnimationFrame, useMotionValue, useReducedMotion } from 'motion/react';
import { BUILT_IN_TEMPLATES, ENGINES } from 'shared';
import ProviderLogo from '../../components/ProviderLogo.tsx';
import { AGENT_LOOP, GRID_HOVER, WALL, WALL_CLOSE_UP, WALL_LEAVE, WALL_RIPPLE, agentIn, agentOut, wallBend, wallFade, wallLeave, wallOpen, type SetupViewV2 } from '../../motion.ts';
import { portraitUrl } from '../../portraits.ts';
import { buildTiles, cellId, perspective, PER_SIDE, freePlaces, placeAgent, placeTile, wrap, type Cell, type View } from './wall.ts';

/** Welcome's faces, by column and row from the grid's middle. */
const TILES = buildTiles({
  '-2,-1': 'chris-wong.webp', '0,-1': 'van-chow.webp', '2,-1': 'oscar-yip.webp',
  '-3,0': 'neville-yiu.webp', '-1,0': 'gwen-ho.webp', '1,0': 'derek-fung.webp', '3,0': 'gloria-tsui.webp',
  '-2,1': 'venus-lau-1.webp', '0,1': 'felix-wong.webp', '2,1': 'keung-mak.webp',
});
/** Who the greeting features, in no fixed order: five agents at a time and, in a slot of its own, the logo of one of the
 *  AI tools they run on. Three on each side. */
const TOOLS = Object.values(ENGINES).filter((engine) => !engine.comingSoon).map(({ id, label }) => ({ id, name: label }));
const AGENTS = [...BUILT_IN_TEMPLATES.map(({ id, name, portrait }) => ({ id, name, portrait })), ...TOOLS.map((tool) => ({ ...tool, portrait: null }))];
const AGENT_SLOTS = 5;
const SLOTS = AGENT_SLOTS + 1;
const COLS = 7;
const BY_CELL = new Map(TILES.map((tile) => [tile.key, tile]));
const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const between = ([min, max]: readonly [number, number]) => min + Math.random() * (max - min);

/** Hovering a tile on Welcome: the tiles around it step away from it, less with distance, as in FirstRun's grid. */
function hoverMove([c, r]: Cell, lifted: Cell | null): CSSProperties {
  if (!lifted) return {};
  const dx = c - lifted[0], dy = r - lifted[1], d = Math.hypot(dx, dy);
  const push = d ? (GRID_HOVER.push / 0.75) * Math.max(0, 1 - (d - 1) / (GRID_HOVER.reach - 1)) : 0;
  return push ? { translate: `${(dx / d) * push}% ${(dy / d) * push}%` } : {};
}

/** Welcome's grid and the greeting's background, as one set of tiles that stays mounted: Get started grows the grid and
 *  bends it around the Manager, where it keeps turning slowly while agents fade in and out of it at random; Back flattens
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
  /** 0 on Welcome and the greeting, 1 once the wall has swept away for the steps. */
  const left = useMotionValue(shown ? 0 : 1);
  /** How far each agent has popped out, and where. */
  const agents = useRef<(HTMLDivElement | null)[]>([]);
  const [pops] = useState(() => AGENTS.map(() => motionValue(0)));
  const cells = useRef<Cell[]>(AGENTS.map(() => [0, 0]));
  /** `turn`: how many columns the wall has turned. `shift`: see `settle`. */
  const clock = useRef({ time: 0, turn: 0, shift: 0, since: 0 });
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
    // Back: Welcome's faces have to end up in their own places, however far the wall has turned. So every tile hands its
    // look on the wall to the one that belongs where it now is, and only the last half column is left to turn back.
    const settle = () => {
      const c = clock.current, b = bend.get(), whole = Math.round(c.turn * b);
      if (!whole) return;
      c.turn -= whole / b;
      c.shift = wrap(c.shift + whole);
      cells.current = cells.current.map(([col, row]) => [wrap(col - whole), row]);
      TILES.forEach(({ cell }, i) => { 
        const el = tiles.current[i];
        if (el) el.dataset.tint = BY_CELL.get(cellId([wrap(cell[0] + c.shift), cell[1]]))!.tint;
      });
    };
    if (!to) settle();
    if (reduced) { bend.jump(to); return; }
    // Leaving during Welcome's opening: finish the opening on the way.
    if (to) animate(open, 1, wallOpen);
    const move = animate(bend, to, wallBend);
    return () => move.stop();
  }, [welcome, reduced, bend, open]);

  useEffect(() => {
    if (reduced) { left.jump(shown ? 0 : 1); return; }
    const move = animate(left, shown ? 0 : 1, wallLeave);
    return () => move.stop();
  }, [shown, reduced, left]);

  // Each slot runs on its own: an agent fades in on the side with fewer of them, stays a while and fades back, then another one
  // does somewhere else, without end. Under reduced motion the first ones stay.
  const greeting = view === 'greeting';
  const [arriving] = useState(() => ({ current: true }));
  useEffect(() => { if (welcome) arriving.current = true; }, [welcome, arriving]);
  useEffect(() => {
    if (!greeting) return;
    let live = true;
    const timers = new Set<number>();
    const wait = (ms: number) => new Promise<void>((done) => {
      const timer = window.setTimeout(() => { timers.delete(timer); done(); }, ms);
      timers.add(timer);
    });
    /** Who is out, by slot, and the last agent and logo that left: they wait, so nobody comes straight back. */
    const out = new Map<number, number>();
    const rested = { agent: -1, tool: -1 };
    /** When the latest one leaves: the next leaves at least `apart` later. */
    let leaving = 0;
    const next = (slot: number, last?: Cell) => {
      const busy = [...out.values()];
      const turn = clock.current.turn;
      const on = (side: number) => busy.map((agent) => cells.current[agent]).filter(([col]) => wrap(col - turn) * side > 0);
      const sides = [-1, 1].map((side) => ({ side, taken: on(side), at: Math.random() }))
        .filter(({ taken }) => taken.length < PER_SIDE).sort((a, b) => a.taken.length - b.taken.length || a.at - b.at);
      const places = sides.map(({ side, taken }) => freePlaces(side, taken, size.current, turn)).find((list) => list.length) ?? [];
      const fresh = places.filter((cell) => !last || cellId(cell) !== cellId(last));
      const tool = slot >= AGENT_SLOTS;
      const waiting = AGENTS.map((_, i) => i).filter((i) => !AGENTS[i].portrait === tool && !busy.includes(i) && i !== rested.agent && i !== rested.tool);
      if (!places.length || !waiting.length) return null;
      const agent = pick(waiting);
      cells.current[agent] = pick(fresh.length ? fresh : places);
      out.set(slot, agent);
      return agent;
    };
    const run = async (slot: number, delay: number) => {
      await wait(delay);
      let last: Cell | undefined;
      while (live) {
        const agent = next(slot, last);
        if (agent !== null) {
          if (reduced) { pops[agent].jump(1); return; }
          animate(pops[agent], 1, agentIn);
          await wait(between(AGENT_LOOP.stay));
          leaving = Math.max(performance.now(), leaving + AGENT_LOOP.apart);
          await wait(leaving - performance.now());
          await animate(pops[agent], 0, agentOut);
          if (!live) return;
          out.delete(slot);
          last = cells.current[agent];
          rested[slot < AGENT_SLOTS ? 'agent' : 'tool'] = agent;
        }
        await wait(between(AGENT_LOOP.gap));
      }
    };
    const start = reduced ? 0 : arriving.current ? AGENT_LOOP.arriving : AGENT_LOOP.returning;
    const order = Array.from({ length: SLOTS }, (_, slot) => ({ slot, at: slot < AGENT_SLOTS ? Math.random() : 1 })).sort((a, b) => a.at - b.at);
    order.forEach(({ slot }, k) => void run(slot, reduced ? 0 : start + (k && Math.random() * AGENT_LOOP.spread)));
    arriving.current = false;
    return () => {
      live = false;
      for (const timer of timers) window.clearTimeout(timer);
      for (const pop of pops) if (reduced) pop.jump(0); else animate(pop, 0, agentOut);
    };
  }, [greeting, reduced, pops, arriving]);

  const plan = useMemo(() => TILES.map((tile) => {
    const url = portraitUrl(tile.portrait);
    return { tile, face: url ? { backgroundImage: `url("${url}")` } : null };
  }), []);

  useAnimationFrame((_, delta) => {
    if (!root.current || !camera.current) return;
    const v = size.current, b = bend.get(), o = open.get(), c = clock.current, gone = left.get();
    c.since += delta / 1000;
    if (!b) { c.time = 0; c.turn = 0; } else if (gone < 1 && !reduced) {
      const seconds = Math.min(delta, 50) / 1000;
      c.time += seconds;
      if (!welcome) c.turn += seconds / WALL.turn;
    }
    const drift = { time: c.time, turn: c.turn * b + gone * WALL_LEAVE.columns };
    const now = [v.width, v.height, v.tile, v.centre, b, o, c.time, c.turn, gone, Math.min(c.since, 1), ...pops.map((pop) => pop.get())].join();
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
      const at = placeAgent(cell, v, b, drift, pop);
      el.style.transform = at.transform;
      el.style.opacity = at.opacity.toFixed(3);
      away.set(cellId(cell), Math.min(1, pop));
      if (agent.portrait) away.set(cellId([cell[0], cell[1] + 1]), Math.min(1, pop) * 0.8);
    });
    plan.forEach(({ tile }, i) => {
      const el = tiles.current[i];
      if (!el) return;
      const { transform, opacity } = placeTile(tile, BY_CELL.get(cellId([wrap(tile.cell[0] + c.shift), tile.cell[1]]))!.curved, v, b, o, drift);
      const arrived = reduced ? 1 : Math.min(1, Math.max(0, (c.since - Math.hypot(...tile.cell) * WALL_RIPPLE.step) / WALL_RIPPLE.each));
      el.style.transform = transform;
      el.style.opacity = (opacity * arrived * (1 - (away.get(tile.key) ?? 0))).toFixed(3);
      el.style.visibility = opacity < 0.004 ? 'hidden' : 'visible';
    });
  });

  const enter = (cell: Cell) => (e: PointerEvent) => { if (e.pointerType === 'mouse') setLifted(cell); };
  // Under reduced motion the grid and the wall crossfade instead of one becoming the other.
  return <motion.div key={reduced ? String(welcome) : 'wall'} ref={root} className="v2-wall" aria-hidden data-view={view} data-hover={(welcome && settled) || undefined}
    initial={{ opacity: reduced || !shown ? 0 : 1 }} animate={{ opacity: shown ? 1 : 0, scale: shown ? 1 : WALL_LEAVE.scale }} transition={reduced ? wallFade : wallLeave} onPointerLeave={() => setLifted(null)}>
    <div ref={camera} className="v2-wall-camera">
      {plan.map(({ tile, face }, i) => <div key={tile.key} ref={(el) => { tiles.current[i] = el; }} className="v2-tile" data-tint={tile.tint}>
        <div className="v2-tile-body" data-face={!!face || undefined} data-lit={tile.lit || undefined} data-lifted={(welcome && lifted === tile.cell) || undefined} data-still={reduced || undefined}
          onPointerEnter={enter(tile.cell)} style={welcome && !reduced ? hoverMove(tile.cell, lifted) : undefined}>
          {face && <span className="v2-tile-face" style={face} />}
        </div>
      </div>)}
    </div>
    <div className="v2-wall-agents">
      {AGENTS.map(({ id, name, portrait }, i) => <div key={id} ref={(el) => { agents.current[i] = el; }} className="v2-tile v2-agent">
        <div className="v2-tile-body">
          {portrait ? <span className="v2-tile-face" style={{ backgroundImage: `url("${portraitUrl(portrait)}")` }} /> : <ProviderLogo engine={id} size={142} className={id} />}
        </div>
        {portrait && <span className="v2-agent-name">{name}</span>}
      </div>)}
    </div>
  </motion.div>;
}
