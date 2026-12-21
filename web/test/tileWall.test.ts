import { describe, expect, it } from 'vitest';
import { freePlaces, wrap, type Cell, type View } from '../src/demo/v2/wall.ts';

const wide: View = { width: 1440, height: 759, tile: 75, gap: 11, centre: 0 };
const narrow: View = { ...wide, width: 1100, height: 900 };
const turns = Array.from({ length: 90 }, (_, i) => i * 0.37);

/** Fills a side the way the greeting does, always taking the first or last place offered. */
const fill = (side: number, view: View, turn: number, last: boolean) => {
  const taken: Cell[] = [];
  for (let k = 0; k < 3; k++) { const cell = freePlaces(side, taken, view, turn).at(last ? -1 : 0); if (cell) taken.push(cell); }
  return taken;
};

describe('where the greeting’s agents appear', () => {
  it('fits three on a side, each in its own column, however far the wall has turned', () => {
    for (const turn of turns) for (const side of [-1, 1]) for (const last of [false, true]) {
      const taken = fill(side, wide, turn, last);
      expect(taken).toHaveLength(3);
      expect(new Set(taken.map(([c]) => c)).size).toBe(3);
    }
  });

  it('never puts two on one vertical line in a narrow window either', () => {
    for (const turn of turns) for (const side of [-1, 1]) {
      const taken = fill(side, narrow, turn, false);
      expect(taken.length).toBeGreaterThan(0);
      expect(new Set(taken.map(([c]) => c)).size).toBe(taken.length);
    }
  });

  it('stays on its side, clear of the Manager', () => {
    for (const turn of turns) {
      expect(freePlaces(-1, [], wide, turn).every(([c]) => wrap(c - turn) <= -3.2)).toBe(true);
      expect(freePlaces(1, [], wide, turn).every(([c]) => wrap(c - turn) >= 4.1)).toBe(true);
    }
  });
});
