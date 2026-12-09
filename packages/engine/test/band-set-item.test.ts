import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadRuleset, startAction } from '../src/index.ts';
import { readPack } from './packs.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const loaded = loadRuleset([readPack(`${root}packages/spec/tests/packs/test-power-rolls`)]);
if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
const ruleset = loaded.ruleset;
const character = {
  specVersion: '0.1.0',
  id: 'hero',
  packs: [{ id: 'test-power-rolls', version: '0.1.0' }],
};

/** 2d10 (7 and 4) + might 2: 13 before the band set's `total`. */
function roll(situational: Record<string, number>, action = 'test') {
  const faces = [7, 4];
  const result = startAction(
    ruleset,
    character,
    {
      action: { id: `test-power-rolls:${action}` },
      situational,
      ...(action === 'strike' ? { participants: { target: [{ id: 'a', values: {} }] } } : {}),
    },
    () => [faces.shift() as number],
  );
  if (!('status' in result) || result.status !== 'finished') throw new Error('not finished');
  return result.log;
}

const sum = (items: { value?: number }[]) => items.reduce((n, i) => n + (i.value ?? 0), 0);

describe("a band set's total in the log", () => {
  it('adds an edge as an item, so the parts sum to the total', () => {
    const entry = roll({ 'test-power-rolls:edges': 1 })[0];
    expect(entry).toMatchObject({ total: 15, bounded: 13 });
    expect(entry?.items?.at(-1)).toEqual({
      kind: 'flat',
      value: 2,
      source: { type: 'bandSet', id: 'test-power-rolls:power' },
      tags: [],
      tallies: ['edges'],
    });
    expect(sum(entry?.items ?? [])).toBe(15);
  });

  it('adds a bane as a negative item', () => {
    const entry = roll({ 'test-power-rolls:banes': 1 })[0];
    expect(entry).toMatchObject({ total: 11, bounded: 13 });
    expect(entry?.items?.at(-1)).toMatchObject({ value: -2, tallies: ['banes'] });
    expect(sum(entry?.items ?? [])).toBe(11);
  });

  it('adds nothing when the total is unchanged', () => {
    for (const situational of [
      {},
      { 'test-power-rolls:edges': 1, 'test-power-rolls:banes': 1 },
      { 'test-power-rolls:edges': 2 },
    ]) {
      const entry = roll(situational)[0];
      expect(entry).not.toHaveProperty('bounded');
      expect(entry?.items).toHaveLength(2);
      expect(entry?.items?.some((i) => i.source.type === 'bandSet')).toBe(false);
      expect(sum(entry?.items ?? [])).toBe(entry?.total);
    }
  });

  it('gives a roll classified again its own item, not the earlier roll', () => {
    const log = roll({ 'test-power-rolls:edges': 1 }, 'strike');
    // The roll and the target's tier: each entry has one band set item of its own.
    expect(log.map((e) => e.items?.filter((i) => i.source.type === 'bandSet').length)).toEqual([
      1, 1,
    ]);
    for (const entry of log) expect(sum(entry.items ?? [])).toBe(entry.total);
  });
});
