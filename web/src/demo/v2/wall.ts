import { WALL } from '../../motion.ts';

/** The tiles behind Welcome and the greeting: one sheet that is flat and small on Welcome (`bend` 0), then grows and
 *  curves around the Manager (`bend` 1). Pure geometry; TileWall.tsx draws it. */

/** Welcome's grid, 7 × 3, in the middle of a sheet that reaches past the window's edges once it has grown. */
const GRID = { cols: 3, rows: 1 };
const SHEET = { cols: 10, rows: 3 };
/** Welcome's stronger plain tiles, on a diagonal between the faces. */
const WELCOME_LIT = new Set(['-1,1', '0,0', '1,-1']);
/** The tiles that stand out, scattered evenly all the way around the wall: a few lit ones and some in between. */
const LIT = new Set(['-9,-2', '-6,1', '-3,-1', '0,1', '3,-2', '6,0', '8,2']);
const MID = new Set(['-10,1', '-8,2', '-7,-1', '-5,-2', '-4,1', '-2,-2', '-1,0', '2,1', '4,-1', '5,2', '7,1', '9,-1', '10,-2']);
/** The rest: a fixed 0–1 number per tile decides which are faint and which barely there. */
const seeded = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
/** A tile's size in CSS px before scaling, as in first-run-v2.css. */
export const TILE = 150;

export type Cell = readonly [col: number, row: number];
export interface Tile {
  key: string; cell: Cell; portrait?: string;
  /** Opacity on Welcome (0: only part of the wall) and on the wall. */
  flat: number; curved: number;
  /** One of Welcome's few stronger plain tiles. */
  lit: boolean;
  /** Its colour on the wall (first-run-v2.css). */
  tint: 'hint' | 'faint' | 'mid' | 'lit';
}

export const cellId = ([c, r]: Cell) => `${c},${r}`;
/** The wall turns without end: a column that leaves on the left comes back on the right, both past the window's edge. */
const AROUND = SHEET.cols * 2 + 1;
export const wrap = (col: number) => col - AROUND * Math.round(col / AROUND);
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const smooth = (n: number) => { const x = clamp(n); return x * x * (3 - 2 * x); };

/** Every tile of the sheet; `faces` are Welcome's portraits, by cell. */
export function buildTiles(faces: Record<string, string>): Tile[] {
  const tiles: Tile[] = [];
  for (let r = -SHEET.rows; r <= SHEET.rows; r++) for (let c = -SHEET.cols; c <= SHEET.cols; c++) {
    const portrait = faces[cellId([c, r])];
    // Welcome: fainter toward the grid's edges, as an oval; the faces at the ends of the middle row are only a hint.
    const onWelcome = Math.abs(c) <= GRID.cols && Math.abs(r) <= GRID.rows;
    const hint = portrait && Math.abs(c) === GRID.cols ? 0.45 : 1;
    tiles.push({ key: cellId([c, r]), cell: [c, r], portrait,
      flat: onWelcome ? clamp((1.35 - Math.hypot(c / 3.5, r / 1.5)) / 0.8) * hint : 0,
      lit: WELCOME_LIT.has(cellId([c, r])),
      curved: [1, 1, 0.9, 0.7][Math.abs(r)], tint: LIT.has(cellId([c, r])) ? 'lit' : MID.has(cellId([c, r])) ? 'mid'
        : seeded((c + 20) * 7 + (r + 5) * 31) < 0.4 ? 'faint' : 'hint' });
  }
  return tiles;
}

/** Where a featured agent can appear, in columns from the Manager. The wall carries it to the left while it's out, by
 *  CARRY columns at most, so the right side starts further out and the left side stops sooner: it never reaches the
 *  Manager or the window's edge. */
const NEAREST = { left: 3.2, right: 4.1 } as const;
const CARRY = 0.7;
/** Two agents on a side never share a column, so they never stand on one vertical line, and in neighbouring columns they
 *  are two rows apart, so neither covers the other's name. */
const apart = (a: Cell, b: Cell) => {
  const cols = Math.abs(wrap(a[0] - b[0]));
  return cols >= 2 || (cols === 1 && Math.abs(a[1] - b[1]) >= 2);
};
/** The most agents on one side. */
export const PER_SIDE = 3;
/** Whether `more` agents still fit on `cells` beside the ones in `taken`. */
const fits = (more: number, cells: readonly Cell[], taken: readonly Cell[]): boolean => more <= 0
  || cells.some((cell) => taken.every((other) => apart(cell, other)) && fits(more - 1, cells, [...taken, cell]));
/** The free cells on one side (-1 left, 1 right), away from the agents already out there, once the wall has turned by
 *  `turn` columns: those that leave the most room for the side's other agents (a narrow window has fewer columns). */
export function freePlaces(side: number, taken: readonly Cell[], view: View, turn: number): Cell[] {
  const left = side < 0, reach = agentReach(view);
  const all: Cell[] = [];
  for (let c = -SHEET.cols; c <= SHEET.cols; c++) {
    const at = wrap(c - turn) * side;
    if (at >= NEAREST[left ? 'left' : 'right'] && seenAt(left ? at + CARRY : at, view) <= reach) for (let r = -2; r <= 2; r++) all.push([c, r]);
  }
  const free = all.filter((cell) => taken.every((other) => apart(cell, other)));
  for (let more = PER_SIDE - taken.length - 1; more > 0; more--) {
    const roomy = free.filter((cell) => fits(more, all, [...taken, cell]));
    if (roomy.length) return roomy;
  }
  return free;
}

export interface View {
  width: number; height: number;
  /** Welcome's grid: a tile's size, the gap, and how far its centre is below the window's (negative: above). */
  tile: number; gap: number; centre: number;
}

/** The wall is drawn for 1920 × 1080 and scaled to cover any window. */
const unit = ({ width, height }: View) => Math.max(width / 1920, height / 1080);
export const perspective = (view: View, bend: number) => mix(900, WALL.eye * unit(view), bend);
/** How far from the middle a column of the bent wall is seen, and how far out an agent can be with its name still inside
 *  the window (px). */
const seenAt = (col: number, view: View) => {
  const angle = (col * WALL.pitch) / WALL.radius;
  return (Math.sin(angle) * WALL.radius * WALL.eye * unit(view)) / Math.max(1, WALL.eye + WALL.back - (1 - Math.cos(angle)) * WALL.radius);
};
const agentReach = (view: View) => Math.max(0, view.width / 2 - 16 - 90 * WALL.agent * unit(view));

/** Where the wall is in its endless movement: seconds of swell so far, and how many columns it has turned. */
export interface Drift { time: number; turn: number }
/** A cell on the sheet. The wall turns anti-clockwise seen from above, so its tiles move to the left. */
function onSheet([c, r]: Cell, view: View, bend: number, { time, turn }: Drift) {
  const u = unit(view);
  const pitch = mix(view.tile + view.gap, WALL.pitch * u, bend);
  const col = wrap(c - turn);
  // A slow swell runs through the sheet.
  const swell = Math.sin((time / WALL.swell.every) * 2 * Math.PI - col * 0.7 - r * 0.5) * WALL.swell.by;
  const radius = (WALL.radius * u) / Math.max(bend, 0.0001);
  const angle = (col * pitch) / radius;
  return {
    x: Math.sin(angle) * (radius - swell * u * bend),
    y: r * pitch + mix(view.centre, WALL.drop * u, bend),
    z: (1 - Math.cos(angle)) * radius + (swell - WALL.back) * u * bend,
    angle, scale: mix(view.tile / TILE, WALL.size * u, bend),
  };
}
const matrix = (x: number, y: number, z: number, angle: number, scale: number) =>
  `translate(-50%, -50%) translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateY(${(-angle).toFixed(4)}rad) scale(${scale.toFixed(4)})`;

/** Where one tile is; `curved` is its opacity on the wall. `open` runs 0 to 1 as Welcome's camera pulls back. */
export function placeTile(tile: Tile, curved: number, view: View, bend: number, open: number, drift: Drift) {
  const { x, y, z, angle, scale } = onSheet(tile.cell, view, bend, drift);
  // Welcome opens on a close-up: the faces stand forward of the plain tiles.
  const close = 1 - open;
  const [dx, dy] = tile.cell;
  const depth = tile.portrait ? (Math.hypot(dx, dy) === 1 ? 110 : 20) : -90;
  // Fades out toward the Manager and is clear behind him (whose portrait is blended, so a tile would show through it), wherever the turning takes it, and
  // by the time he arrives halfway through the bend.
  const eye = perspective(view, bend);
  const seen = Math.abs(x * eye / Math.max(1, eye - z));
  const figure = Math.min(view.height * 1.5, Math.min(view.width, 1440) / 2 * 2.25) * 0.84;
  const clear = smooth((seen - figure * 0.16) / (figure * 0.44));
  return { transform: matrix(x + dx * view.tile * 0.26 * close, y + dy * view.tile * 0.36 * close, z + depth * close, angle, scale),
    opacity: mix(tile.flat, curved * clear, smooth(bend * 2)) };
}

/** A featured agent on its cell, wherever the wall has carried it: flat, facing the user and the same size everywhere. It
 *  fades in as it grows a little. */
export function placeAgent(cell: Cell, view: View, bend: number, drift: Drift, pop: number) {
  const { x, y, z } = onSheet(cell, view, bend, drift);
  const eye = perspective(view, bend), near = eye / Math.max(1, eye - z), scale = WALL.agent * unit(view);
  const reach = agentReach(view);
  return { transform: `translate(-50%, -50%) translate(${Math.min(reach, Math.max(-reach, x * near)).toFixed(2)}px, ${(y * near).toFixed(2)}px) scale(${(scale * mix(0.82, 1, pop)).toFixed(4)})`,
    opacity: clamp(pop) };
}
