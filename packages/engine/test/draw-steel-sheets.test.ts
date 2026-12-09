import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import {
  applyChanges,
  computeSheet,
  loadRuleset,
  type Ruleset,
  startAction,
} from '../src/index.ts';
import type { CharacterDoc } from '../src/core/pack-types.ts';
import { readPack } from './packs.ts';

// Draw Steel's sheets that aren't creatures (the party's, the Director's: `sheet.creature` false)
// show their own groups only; a hero's and a monster's show the creature's, hero resources on a
// hero's only.

const root = fileURLToPath(new URL('../../..', import.meta.url));
const heroes = readPack(`${root}packs/draw-steel/heroes`);
const monsters = readPack(`${root}packs/draw-steel/monsters`);

function rules(...packs: (typeof heroes)[]): Ruleset {
  const loaded = loadRuleset(packs);
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
  return loaded.ruleset;
}

const pin = (pack: typeof heroes) => ({ id: pack.manifest.id, version: pack.manifest.version });

/** Runs a creation start's action on a blank sheet and applies what it proposes. */
function create(ruleset: Ruleset, packs: (typeof heroes)[], action: string): CharacterDoc {
  const blank = {
    specVersion: '0.4.0',
    id: 'sheet',
    packs: packs.map(pin),
    creating: true,
  } as CharacterDoc;
  const run = startAction(ruleset, blank, { action: { id: action } });
  if (!('status' in run) || run.status !== 'finished') throw new Error(JSON.stringify(run));
  const applied = applyChanges(
    ruleset,
    blank,
    run.proposedChanges.map((p) => p.change),
  );
  if (!applied.ok) throw new Error(JSON.stringify(applied.errors));
  return applied.character;
}

type Group = { id: string; shown: boolean; fields?: string[]; actions?: number[] };

function shown(ruleset: Ruleset, doc: CharacterDoc) {
  const sheet = computeSheet(ruleset, doc);
  expect(sheet.errors).toEqual([]);
  const groups = sheet.groups as Group[];
  const values = sheet.values as Record<string, { value: unknown; shown?: boolean }>;
  const actions = sheet.actions as { action: string }[];
  return {
    values,
    groups: groups.filter((g) => g.shown).map((g) => g.id),
    fields: Object.keys(values).filter((f) => values[f]?.shown),
    actions: groups
      .filter((g) => g.shown && g.actions)
      .flatMap((g) => g.actions!.map((i) => actions[i]?.action)),
    offered: actions.map((a) => a.action),
  };
}

const ds = (id: string) => `draw-steel-heroes:${id}`;
const dm = (id: string) => `draw-steel-monsters:${id}`;

// The rows that build a hero's numbers: a monster's stat block sets these, so they add nothing.
const buildRows = [
  'characteristics.might.base',
  'stamina.base',
  'stamina.perLevel',
  'stamina.bonus',
  'size.base',
  'speed.base',
];

describe('the party sheet', () => {
  const ruleset = rules(heroes);
  const party = create(ruleset, [heroes], ds('create-party'));

  it('is made by the party start with a token per hero', () => {
    expect(party.creating).toBeFalsy();
    expect(party.features?.map((e) => e.item)).toEqual([ds('parties.party')]);
    expect(party.values?.[ds('heroTokens')]).toBe(4);
  });

  it('shows the hero token pool, its actions and the party item, and none of a creature', () => {
    const sheet = shown(ruleset, party);
    expect(sheet.groups).toEqual(['party', 'party-actions', 'party-sheet']);
    expect(sheet.fields).toEqual([ds('heroTokens')]);
    expect(sheet.actions).toEqual([ds('start-session'), ds('award-hero-token')]);
  });

  it('is never winded, dying or dead', () => {
    const { values } = shown(ruleset, party);
    expect(values[ds('stamina.isWinded')]?.value).toBe(false);
    expect(values[ds('stamina.dying')]?.value).toBe(false);
    expect(values[ds('stamina.dead')]?.value).toBe(false);
  });

  it('shows the same with the monsters pack', () => {
    const both = rules(heroes, monsters);
    const doc = { ...party, packs: [pin(heroes), pin(monsters)] };
    expect(shown(both, doc).groups).toEqual(['party', 'party-actions', 'party-sheet']);
  });

  it('offers no test: it has no characteristics', () => {
    expect(shown(ruleset, party).offered).not.toContain(ds('test'));
    const both = rules(heroes, monsters);
    const { offered } = shown(both, { ...party, packs: [pin(heroes), pin(monsters)] });
    expect(offered).not.toContain(ds('test'));
    expect(offered).not.toContain(dm('either-test'));
  });
});

describe("a hero's sheet", () => {
  const ruleset = rules(heroes);
  const khorva = parse(
    readFileSync(`${root}examples/characters/draw-steel-khorva.yaml`, 'utf8'),
  ) as CharacterDoc;

  it("keeps the creature's groups and has none of the party's", () => {
    const sheet = shown(ruleset, khorva);
    for (const group of ['summary', 'characteristics', 'stamina', 'abilities', 'combat'])
      expect(sheet.groups).toContain(group);
    for (const group of ['party', 'party-actions', 'party-sheet'])
      expect(sheet.groups).not.toContain(group);
    for (const field of ['stamina.current', 'surges.current', 'characteristics.might.base'])
      expect(sheet.fields).toContain(ds(field));
    expect(sheet.fields).not.toContain(ds('heroTokens'));
  });

  it('shows the build rows behind its numbers and offers tests', () => {
    const sheet = shown(ruleset, khorva);
    for (const field of buildRows) expect(sheet.fields).toContain(ds(field));
    expect(sheet.offered).toContain(ds('test'));
  });
});

describe("the Director's sheet", () => {
  const ruleset = rules(heroes, monsters);
  const director = create(ruleset, [heroes, monsters], dm('create-director'));

  it('shows Malice, the encounter it runs and its Malice groups, and none of a creature', () => {
    const sheet = shown(ruleset, director);
    expect(sheet.groups).toEqual([
      'director',
      'director-combat',
      'malice-features',
      'director-sheet',
      'malice-actions',
    ]);
    expect(sheet.fields).toEqual([
      ds('combat.active'),
      dm('malice'),
      dm('director.heroes'),
      dm('director.victories'),
    ]);
    expect(sheet.actions).toEqual([ds('start-combat'), dm('gain-malice')]);
  });

  it('runs the round and the end of combat once combat starts', () => {
    const fighting = {
      ...director,
      values: { ...director.values, [ds('combat.active')]: true },
    } as CharacterDoc;
    const sheet = shown(ruleset, fighting);
    expect(sheet.fields).toContain(ds('combat.round'));
    expect(sheet.actions).toEqual(expect.arrayContaining([ds('start-round'), ds('end-combat')]));
    expect(sheet.actions).not.toContain(ds('start-turn'));
  });

  it('is never winded, dying or dead', () => {
    const { values } = shown(ruleset, director);
    expect(values[ds('stamina.isWinded')]?.value).toBe(false);
    expect(values[ds('stamina.dying')]?.value).toBe(false);
    expect(values[ds('stamina.dead')]?.value).toBe(false);
  });

  it('offers no test: it has no characteristics', () => {
    const { offered } = shown(ruleset, director);
    expect(offered).not.toContain(ds('test'));
    expect(offered).not.toContain(dm('either-test'));
  });

  it('holds its item in the director-sheet group', () => {
    const sheet = computeSheet(ruleset, director);
    const group = (sheet.groups as (Group & { items?: { activation: number }[] })[]).find(
      (g) => g.id === 'director-sheet',
    );
    expect(group?.shown).toBe(true);
    expect(group?.items?.map((m) => sheet.activations[m.activation]?.item)).toEqual([
      dm('directors.director'),
    ]);
  });
});

describe("a monster's sheet", () => {
  const ruleset = rules(heroes, monsters);
  const monarch = parse(
    readFileSync(`${root}examples/characters/draw-steel-goblin-monarch.yaml`, 'utf8'),
  ) as CharacterDoc;

  it("shows a creature's groups and its stat block, without hero resources", () => {
    const sheet = shown(ruleset, monarch);
    for (const group of ['summary', 'characteristics', 'stamina', 'abilities', 'monster'])
      expect(sheet.groups).toContain(group);
    for (const group of ['resources', 'party', 'director'])
      expect(sheet.groups).not.toContain(group);
    expect(sheet.fields).toContain(ds('stamina.current'));
    expect(sheet.fields).toContain(ds('characteristics.might.score'));
    for (const field of ['surges.current', 'victories', 'characteristics.might.base'])
      expect(sheet.fields).not.toContain(ds(field));
  });

  it("shows its Stamina, size and speed without a hero's build rows, and offers tests", () => {
    const sheet = shown(ruleset, monarch);
    for (const field of ['stamina.max', 'size.value', 'speed'])
      expect(sheet.fields).toContain(ds(field));
    for (const field of buildRows) expect(sheet.fields).not.toContain(ds(field));
    expect(sheet.offered).toEqual(expect.arrayContaining([ds('test'), dm('either-test')]));
  });
});
