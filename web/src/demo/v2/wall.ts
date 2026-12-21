import { WALL } from '../../motion.ts';

/** The tiles behind Welcome and the greeting: one sheet that is flat and small on Welcome (`bend` 0), then grows and
 *  curves around the Manager (`bend` 1). Pure geometry; TileWall.tsx draws it. */

/** Welcome's grid, 7 × 3, in the middle of a sheet that reaches past the window's edges once it has grown. */
const GRID = { cols: 3, rows: 1 };
const SHEET = { cols: 8, rows: 2 };
/** A tile's size in CSS px before scaling, as in first-run-v2.css. */
export const TILE = 150;

export type Cell = readonly [col: number, row: number];
export interface Tile {
  key: string; cell: Cell; portrait?: string;
  /** Opacity on Welcome (0: only part of the wall) and on the wall. */
  flat: number; curved: number;
  tint: number;
}

/** A fixed 0–1 number per tile, so the wall looks the same every time. */
const seeded = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
export const cellId = ([c, r]: Cell) => `${c},${r}`;
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const smooth = (n: number) => { const x = clamp(n); return x * x * (3 - 2 * x); };

/** Every tile of the sheet; `faces` are Welcome's portraits, by cell. */
export function buildTiles(faces: Record<string, string>): Tile[] {
  const tiles: Tile[] = [];
  for (let r = -SHEET.rows; r <= SHEET.rows; r++) for (let c = -SHEET.cols; c <= SHEET.cols; c++) {
    const portrait = faces[cellId([c, r])];
    const n = (c + 20) * 7 + (r + 5) * 31;
    // Welcome: fainter toward the grid's edges, as an oval; the faces at the ends of the middle row are only a hint.
    const onWelcome = Math.abs(c) <= GRID.cols && Math.abs(r) <= GRID.rows;
    const hint = portrait && Math.abs(c) === GRID.cols ? 0.45 : 1;
    tiles.push({ key: cellId([c, r]), cell: [c, r], portrait,
      flat: onWelcome ? clamp((1.35 - Math.hypot(c / 3.5, r / 1.5)) / 0.8) * hint : 0,
      curved: [1, 0.85, 0.5][Math.abs(r)] * mix(0.45, 1, seeded(n)), tint: Math.floor(seeded(n + 3) * 5) });
  }
  return tiles;
}

/** Where the featured agents pop up, two on each side of the Manager; each set takes the next places. The fifth column
 *  is past the edge of a narrow window, so there it's the fourth, a row lower if it was beside another agent. */
const PLACES: Cell[][] = [
  [[-3, -1], [4, -1], [-5, 0], [3, 1]],
  [[3, -1], [-4, -1], [5, 0], [-3, 1]],
  [[-5, 1], [3, 1], [-3, -1], [5, -1]],
];
export const placesFor = (set: number, view: View): Cell[] => {
  const furthest = view.width / unit(view) < 1700 ? 4 : 5;
  return PLACES[set % PLACES.length].map(([c, r]) => Math.abs(c) > furthest ? [Math.sign(c) * furthest, r || 1] : [c, r]);
};

export interface View {
  width: number; height: number;
  /** Welcome's grid: a tile's size, the gap, and how far its centre is below the window's (negative: above). */
  tile: number; gap: number; centre: number;
}

/** The wall is drawn for 1920 × 1080 and scaled to cover any window. */
const unit = ({ width, height }: View) => Math.max(width / 1920, height / 1080);
export const perspective = (view: View, bend: number) => mix(900, WALL.eye * unit(view), bend);

/** A cell on the sheet, `pop` of the way (past 1 as it springs) out of it, toward the user. `drift` is seconds of slow
 *  movement so far. */
function onSheet([c, r]: Cell, view: View, bend: number, drift: number, pop = 0) {
  const u = unit(view);
  const pitch = mix(view.tile + view.gap, WALL.pitch * u, bend);
  // The sheet sways along its own curve while a slow swell runs through it.
  const sway = Math.sin((drift / WALL.sway.every) * 2 * Math.PI) * WALL.sway.by;
  const swell = Math.sin((drift / WALL.swell.every) * 2 * Math.PI - c * 0.7 - r * 0.5) * WALL.swell.by;
  const radius = (WALL.radius * u) / Math.max(bend, 0.0001);
  const angle = (c * pitch + sway * u * bend) / radius;
  return {
    x: Math.sin(angle) * (radius - swell * u * bend),
    y: r * pitch + mix(view.centre, WALL.drop * u, bend),
    z: (1 - Math.cos(angle)) * radius + (swell - WALL.back) * u * bend + pop * WALL.pop * u,
    angle, scale: mix(view.tile / TILE, u, bend),
  };
}
const matrix = (x: number, y: number, z: number, angle: number, scale: number) =>
  `translate(-50%, -50%) translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateY(${(-angle).toFixed(4)}rad) scale(${scale.toFixed(4)})`;

/** Where one tile is. `open` runs 0 to 1 as Welcome's camera pulls back. */
export function placeTile(tile: Tile, view: View, bend: number, open: number, drift: number) {
  const { x, y, z, angle, scale } = onSheet(tile.cell, view, bend, drift);
  // Welcome opens on a close-up: the faces stand forward of the plain tiles.
  const close = 1 - open;
  const [dx, dy] = tile.cell;
  const depth = tile.portrait ? (Math.hypot(dx, dy) === 1 ? 110 : 20) : -90;
  // Clear behind the Manager (whose portrait is blended, so a tile would show through it), wherever the sway takes it, and
  // by the time he arrives halfway through the bend.
  const eye = perspective(view, bend);
  const seen = Math.abs(x * eye / Math.max(1, eye - z));
  const figure = Math.min(view.height * 1.5, Math.min(view.width, 1440) / 2 * 2.25) * 0.84;
  const clear = smooth((seen - figure * 0.13) / (figure * 0.17));
  return { transform: matrix(x + dx * view.tile * 0.26 * close, y + dy * view.tile * 0.36 * close, z + depth * close, angle, scale),
    opacity: mix(tile.flat, tile.curved * clear, smooth(bend * 2)) };
}

/** A featured agent popping out of its cell like a bubble: it grows as it comes forward and turns a little to the user. */
export function placeAgent(cell: Cell, view: View, bend: number, drift: number, pop: number) {
  const { x, y, z, angle, scale } = onSheet(cell, view, bend, drift, pop);
  // Its name never runs past the window's edge, however far the pop and the sway take it.
  const eye = perspective(view, bend), near = eye / Math.max(1, eye - z);
  const reach = Math.max(0, view.width / 2 - 16 - 118 * scale * near) / near;
  return { transform: matrix(Math.min(reach, Math.max(-reach, x)), y, z, angle * (1 - 0.25 * clamp(pop)), scale * mix(0.3, 1, pop)), opacity: clamp(pop * 2.5) };
}
