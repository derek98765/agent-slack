import { describe, expect, it } from 'vitest';
import { checkLanePlan, laneItemLines, laneSuffix, type LanePlan } from '../src/lanes.ts';
import { adminGuide } from '../src/prompt.ts';

// Stage 49: the Manager splits a TODO into lanes; the server checks the plan before anything opens.

const items = ['Login page copy', 'Login form validation', 'Settings page', 'Upgrade React', 'Footer links'];
const plan = (lanes: number[][], alone?: number[]): LanePlan => ({ items, lanes: lanes.map((l) => ({ items: l })), ...(alone ? { alone } : {}) });

describe('splitting a TODO into lanes', () => {
  it('accepts a plan with every item in one lane, in order, and at most 3 lanes', () => {
    expect(checkLanePlan(plan([[1, 2, 5], [3], [4]], [4]))).toEqual([]);
    expect(checkLanePlan(plan([[1, 2, 3, 4, 5]]))).toEqual([]);
  });

  it('refuses more than 3 lanes', () => {
    expect(checkLanePlan(plan([[1, 2], [3], [4], [5]]))).toEqual([expect.stringContaining('At most 3 lanes: this plan has 4')]);
  });

  it('refuses an item in two lanes, or twice in one', () => {
    expect(checkLanePlan(plan([[1, 2, 5], [3, 5], [4]]))).toEqual(['Item 5 is in lanes 1 and 2: each item goes in one lane.']);
    expect(checkLanePlan(plan([[1, 2, 2, 5], [3], [4]]))).toContain('Lane 1 lists item 2 twice.');
  });

  it("refuses a lane that changes the TODO's order", () => {
    expect(checkLanePlan(plan([[2, 1, 5], [3], [4]]))).toEqual(["Lane 1 lists item 2 before item 1: keep the TODO's order inside a lane."]);
  });

  it('refuses a plan that leaves items out, names items that are not there, or has an empty lane', () => {
    expect(checkLanePlan(plan([[1, 2], [3]]))).toEqual(['Items 4, 5 are in no lane: every item goes in one.']);
    expect(checkLanePlan(plan([[1, 2, 3, 4, 5, 6]]))).toEqual(['Lane 1 names item 6, but the items are numbered 1 to 5.']);
    expect(checkLanePlan(plan([[1, 2, 3, 4, 5], []]))).toEqual(['Lane 2 has no items.']);
    expect(checkLanePlan({ items: [], lanes: [] })).toEqual(['List the TODO items first.']);
  });

  it('an item that changes sign-in, dependencies or project config runs alone', () => {
    expect(checkLanePlan(plan([[1, 2, 5], [3, 4]], [4]))).toEqual([expect.stringContaining('Item 4 changes sign-in, dependencies or project-wide config, so it runs in a lane of its own (it shares lane 2)')]);
    expect(checkLanePlan(plan([[1, 2, 3, 5], [4]], [4]))).toEqual([]);
    expect(checkLanePlan(plan([[1, 2, 3, 4, 5]], [9]))).toEqual([expect.stringContaining('"alone" names item 9')]);
  });

  it('names lanes 2nd and 3rd, and lists a lane\'s items with their TODO numbers', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(laneSuffix)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
    expect(laneItemLines(plan([[1, 2, 5], [3], [4]], [4]), 1)).toEqual(['1. Login page copy', '2. Login form validation', '5. Footer links']);
    expect(laneItemLines(plan([[1, 2, 5], [3], [4]], [4]), 3)).toEqual(['4. Upgrade React (runs alone)']);
  });

  it("the Manager's channel prompt carries the grouping rule; its DM prompt doesn't", () => {
    const channel = adminGuide(true).join('\n');
    expect(channel).toContain('# Lanes');
    expect(channel).toContain('touch the same files, or where one needs another, go in one lane');
    expect(channel).toContain('sign-in, dependencies');
    expect(channel).toContain('At most 3 lanes');
    expect(adminGuide(false).join('\n')).not.toContain('# Lanes');
  });
});
