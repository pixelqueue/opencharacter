import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import {
  computeSheet,
  continueAction,
  diceFrom,
  startAction,
  type CharacterDoc,
} from '@opencharacter/engine';
import { createText, describeNeed, keys } from '../src/index.ts';
import { load, root } from './packs.ts';

const paused = (result: ReturnType<typeof startAction>) => {
  if (!('status' in result) || result.status !== 'paused')
    throw new Error(JSON.stringify(result).slice(0, 400));
  return result;
};

describe('Mothership', () => {
  const { ruleset, text } = load('mothership/1e');
  const marine: CharacterDoc = {
    specVersion: '0.1.0',
    id: 'marine',
    packs: [{ id: 'mothership-1e', version: '0.3.0' }],
    values: { 'mothership-1e:stats.strength': 34 },
    features: [
      {
        id: 'class',
        item: 'mothership-1e:classes.marine',
        choices: { 'bonus-skills': [{ option: 'trained' }] },
      },
    ],
  };

  it("words a nested choice's prompt from its owner, not its path", () => {
    const sheet = computeSheet(ruleset, marine);
    const trained = sheet.choices.find((c) => c.id === 'trained');
    expect(trained?.owner).toBe(
      'mothership-1e:classes.marine.choices.bonus-skills.options.trained',
    );
    expect(text.choicePrompt(trained!)).toBe('Choose two Trained skills');
    const bonus = sheet.choices.find((c) => c.id === 'bonus-skills')!;
    expect(text.choicePrompt(bonus)).toBe('Choose one Expert skill or two Trained skills');
    expect(text.option(bonus.picks[0]!, { choice: bonus })).toBe('Two Trained skills');
    expect(text.option('mothership-1e:skills.zero-g')).toBe('Zero-G');
  });

  it("words a stat check's dice and what it is rolled against", () => {
    const need = paused(
      startAction(ruleset, marine, {
        action: { id: 'mothership-1e:stat-check' },
        params: { stat: 'mothership-1e:stats.strength' },
        situational: { 'mothership-1e:advantage': true },
        policy: { dice: 'pause' },
      }),
    ).needs;
    const worded = describeNeed(ruleset, text, need);
    expect(worded.title).toBe('Stat check');
    expect(worded.dice).toBe('2d100, keep lowest');
    expect(worded.targets?.find((t) => t.success)).toEqual({
      band: 'success',
      name: 'Success',
      success: true,
      condition: 'Roll under 34 (90+ always fails)',
    });
  });

  it("words a creation roll's dice and the whole roll", () => {
    const blank: CharacterDoc = {
      specVersion: '0.1.0',
      id: 'new',
      packs: [{ id: 'mothership-1e', version: '0.3.0' }],
      creating: true,
    };
    const need = paused(
      startAction(ruleset, blank, {
        action: { id: 'mothership-1e:roll-character' },
        params: { choose: true },
        policy: { dice: 'pause', choices: 'pause', allocations: 'pause' },
      }),
    ).needs;
    const worded = describeNeed(ruleset, text, need);
    expect(worded.dice).toBe('2d10');
    expect(worded.roll).toBe('2d10 + 25');
  });
});

const d = (count: number, sides: number) => ({ kind: 'dice' as const, count, sides });
const flat = (value: number) => ({ kind: 'flat' as const, value });

describe('whole rolls', () => {
  const { text } = load('mothership/1e');

  it('sums the flat items after the dice', () => {
    expect(text.roll([d(2, 10), flat(25)])).toBe('2d10 + 25');
    expect(text.roll([flat(3), d(1, 20), flat(-5)])).toBe('1d20 - 2');
    expect(text.roll([d(1, 20), flat(2), flat(-2)])).toBe('1d20');
    expect(text.roll([flat(4)])).toBe('4');
    expect(text.roll([])).toBe('');
    expect(text.roll([d(2, 6), flat(1)], { times: 2, keep: 'low' })).toBe(
      '2d6 + 1, rolled twice, keep the lower total',
    );
  });

  it('words the items rolled again together, where the first of them is', () => {
    const repeat = { times: 2, keep: 'high' as const, items: [1] };
    expect(text.roll([flat(2), d(2, 6), d(1, 6)], repeat)).toBe(
      '(2d6, rolled twice, keep the higher total) + 1d6 + 2',
    );
    expect(text.dice([d(1, 6), d(2, 6)], repeat)).toBe(
      '1d6 + (2d6, rolled twice, keep the higher total)',
    );
    expect(text.dice([d(2, 6), flat(2)], { ...repeat, items: [0] })).toBe(
      '2d6, rolled twice, keep the higher total',
    );
  });
});

describe('5E', () => {
  const { ruleset, text } = load('5e/srd-5.1');

  it("names a tag, and a set field's members", () => {
    expect(text.tag('5e-srd-5.1:save.int')).toBe('Intelligence saving throw');
    expect(text.tag('save.int', '5e-srd-5.1')).toBe('Intelligence saving throw');
    expect(text.tag('5e-srd-5.1:skill.sleight-of-hand')).toBe('Sleight of Hand');
    expect(text.tag('5e-srd-5.1:save')).toBe('Saving throw');
    expect(text.tag('5e-srd-5.1:no.such')).toBe('5e-srd-5.1:no.such');
    expect(text.tag('save.int')).toBe('save.int');
    // Content, else a field, else a tag, else the ID.
    expect(text.setMember('5e-srd-5.1:armor.shield')).toBe('Shield');
    expect(text.setMember('combat.ac', '5e-srd-5.1')).toBe('Armor Class');
    expect(text.setMember('skill.arcana', '5e-srd-5.1')).toBe('Arcana');
    expect(text.setMember('save.wis', '5e-srd-5.1')).toBe('Wisdom saving throw');
    expect(text.setMember('nothing', '5e-srd-5.1')).toBe('nothing');
  });

  it('names a value option without its own text by its tag or field (B10)', () => {
    const skills = { owner: '5e-srd-5.1:classes.fighter', id: 'skills' };
    expect(text.option('skill.arcana', { choice: skills })).toBe('Arcana');
    expect(text.option('save.wis', { choice: skills })).toBe('Wisdom saving throw');
    expect(text.option('nothing.here', { choice: skills })).toBe('nothing.here');
    // A written option without text falls back the same way, in the action's pack.
    expect(text.option('skill.stealth', { action: '5e-srd-5.1:skill-check' })).toBe('Stealth');
    expect(text.option('#done', { choice: skills })).toBe('Skip the rest');
    expect(text.option('#done')).toBe('Done');
  });

  it("names a rules field's and a parameter's enum values", () => {
    expect(text.fieldValue('5e-srd-5.1:creature.size', 'medium')).toBe('Medium');
    expect(text.fieldValue('5e-srd-5.1:creature.size', 'colossal')).toBe('colossal');
    expect(text.paramValue('5e-srd-5.1:cast-spell', 'slotType', 'pact')).toBe('Pact slot');
    expect(
      text.paramValue('5e-srd-5.1:features.fighter.indomitable#indomitable', 'ability', 'wis'),
    ).toBe('Wisdom');
    expect(keys.paramValueKey('5e-srd-5.1:cast-spell', 'slotType', 'pact')).toEqual({
      pack: '5e-srd-5.1',
      key: 'actions.cast-spell.params.slotType.values.pact.name',
    });
  });

  it('names item fields, template fields and parameters, with their hints', () => {
    expect(text.typeField('5e-srd-5.1:weapon', 'damageType')).toBe('Damage type');
    expect(text.typeField('5e-srd-5.1:armor', 'maxDex')).toBe('Dexterity cap');
    expect(text.typeFieldDescription('5e-srd-5.1:armor', 'maxDex')).toBe(
      'The most Dexterity modifier AC adds.',
    );
    expect(text.typeFieldDescription('5e-srd-5.1:weapon', 'damage')).toBeUndefined();
    expect(text.typeField('5e-srd-5.1:weapon', 'nothing')).toBe('nothing');
    expect(text.templateField('5e-srd-5.1:acBonus')).toBe('AC bonus');
    expect(text.templateFieldDescription('5e-srd-5.1:acBonus')).toBe('Added to AC while worn.');
    expect(text.templateField('5e-srd-5.1:nothing')).toBe('nothing');
    expect(text.param('5e-srd-5.1:skill-check', 'dc')).toBe('DC');
    expect(text.paramDescription('5e-srd-5.1:skill-check', 'dc')).toMatch(/Difficulty Class/);
    expect(text.paramDescription('5e-srd-5.1:skill-check', 'skill')).toBeUndefined();
    expect(text.param('5e-srd-5.1:skill-check', 'nothing')).toBe('nothing');
    expect(keys.typeFieldKey('5e-srd-5.1:weapon', 'damage', 'description')).toEqual({
      pack: '5e-srd-5.1',
      key: 'types.weapon.fields.damage.description',
    });
    expect(keys.templateFieldKey('5e-srd-5.1:acBonus')).toEqual({
      pack: '5e-srd-5.1',
      key: 'templateFields.acBonus.name',
    });
    expect(
      keys.paramKey('mork-borg-core:classes.fanged-deserter#bite', 'dr', 'description'),
    ).toEqual({
      pack: 'mork-borg-core',
      key: 'classes.fanged-deserter.actions.bite.params.dr.description',
    });
  });

  it("words a slotted choice's prompt with its slot", () => {
    const owner = '5e-srd-5.1:features.wizard.spellcasting';
    expect(
      text.choicePrompt({ owner, id: 'spellbook-1', slot: { choice: 'spellbook', number: 1 } }),
    ).toBe('Choose six 1st-level spells for your spellbook');
    expect(
      text.choicePrompt({ owner, id: 'spellbook-3', slot: { choice: 'spellbook', number: 3 } }),
    ).toBe('Choose two spells for your spellbook (level 3)');
  });

  it("words a slotted choice from a wizard's choice list", () => {
    const wizard: CharacterDoc = {
      specVersion: '0.1.0',
      id: 'wizard',
      packs: [{ id: '5e-srd-5.1', version: '0.4.1' }],
      inventory: [],
      features: [{ id: 'class', item: '5e-srd-5.1:classes.wizard', state: { level: 2 } }],
    };
    const prompts = computeSheet(ruleset, wizard)
      .choices.filter((c) => c.slot?.choice === 'spellbook')
      .map((c) => text.choicePrompt(c));
    expect(prompts).toEqual([
      'Choose six 1st-level spells for your spellbook',
      'Choose two spells for your spellbook (level 2)',
    ]);
  });

  it('words too many copies by the type’s own text', () => {
    const twoRaces: CharacterDoc = {
      specVersion: '0.1.0',
      id: 'two-races',
      packs: [{ id: '5e-srd-5.1', version: '0.4.1' }],
      features: [
        { id: 'race1', item: '5e-srd-5.1:races.elf' },
        { id: 'race2', item: '5e-srd-5.1:races.dwarf' },
      ],
    };
    const issue = computeSheet(ruleset, twoRaces).issues.find((i) => i.code === 'too-many-copies');
    expect(issue).toBeDefined();
    expect(text.issue(issue!)).toBe('A character has only one race');
    const bare = createText({
      languages: ['en'],
      packs: {},
      spec: { en: { 'issues.too-many-copies': 'At most {limit}.' } },
    });
    expect(bare.issue(issue!)).toBe('At most 1.');
  });

  it('words too many copies by the type’s or item’s name without its own text', () => {
    const type = '5e-srd-5.1:trait';
    expect(
      text.issue({
        code: 'too-many-copies',
        id: type,
        data: { type, max: 0, count: 1, entries: ['t'], limit: 0 },
      }),
    ).toBe('Trait: too many are held (at most 0).');
    expect(
      text.issue({
        code: 'too-many-copies',
        id: type,
        data: {
          type,
          item: '5e-srd-5.1:weapons.dagger',
          perItem: 1,
          count: 2,
          entries: ['a', 'b'],
          limit: 1,
        },
      }),
    ).toBe('Dagger: too many copies are held (at most 1).');
  });

  it('words a constraint and an error, ids named', () => {
    expect(
      text.issue({
        code: 'constraint-failed',
        id: '5e-srd-5.1:attunement-limit',
        data: { limit: 3, attuned: 4 },
      }),
    ).toMatch(/at most 3 magic items/);
    expect(
      text.error({
        code: 'not-input-field',
        data: { field: '5e-srd-5.1:combat.ac' },
      }),
    ).toBe('"Armor Class" is calculated and cannot be set directly.');
  });

  it('words 4d6 dropping the lowest', () => {
    const blank: CharacterDoc = {
      specVersion: '0.1.0',
      id: 'new',
      packs: [{ id: '5e-srd-5.1', version: '0.4.1' }],
      creating: true,
    };
    let result = paused(
      startAction(
        ruleset,
        blank,
        {
          action: { id: '5e-srd-5.1:create-character' },
          answers: [
            { option: '5e-srd-5.1:races.dwarf' },
            { option: '5e-srd-5.1:subraces.hill-dwarf' },
            { option: '5e-srd-5.1:classes.barbarian' },
            { option: '5e-srd-5.1:backgrounds.acolyte' },
          ],
          // Every choice pauses: the race, subrace, class and background recommend one now.
          policy: { choices: 'pause', dice: 'pause' },
        },
        diceFrom([]),
      ),
    );
    expect(result.needs.step).toBe('method');
    const method = describeNeed(ruleset, text, result.needs);
    expect(method.options.map((o) => o.id)).toContain('roll');
    result = paused(continueAction(ruleset, result, { option: 'roll' }, { dice: 'pause' }));
    const roll = describeNeed(ruleset, text, result.needs);
    expect(roll.dice).toBe('4d6, drop lowest');
    expect(roll.targets).toBeUndefined();
  });
});

describe('Forged in the Dark', () => {
  const { ruleset, text } = load('fitd/scoundrel');

  it('names a situational choice and its values', () => {
    expect(text.situational('fitd-scoundrel:position')).toBe('Position');
    expect(text.situationalValue('fitd-scoundrel:bonusDie', 'devils-bargain')).toBe(
      "Take a devil's bargain (+1d)",
    );
    expect(text.situationalValue('fitd-scoundrel:bonusDie', 'other')).toBe('other');
    // An item's key its type declares falls back to the type's names.
    expect(
      text.stateValue(
        'fitd-scoundrel:designs.arcane',
        'kind',
        'spark-craft',
        'fitd-scoundrel:design',
      ),
    ).toBe('Spark-craft');
  });

  it("words a random draw by its step's prompt and what the die picks among", () => {
    const scoundrel: CharacterDoc = {
      specVersion: '0.1.0',
      id: 'new',
      packs: [{ id: 'fitd-scoundrel', version: '0.3.1' }],
      creating: true,
    };
    const need = paused(
      startAction(ruleset, scoundrel, {
        action: { id: 'fitd-scoundrel:create-scoundrel' },
        params: { random: true },
        policy: { dice: 'pause' },
      }),
    ).needs;
    // No playbook (the pack has none): the first draw is a special ability from the SRD's pool.
    expect(need.draw?.among).toHaveLength(42);
    const worded = describeNeed(ruleset, text, need);
    expect(worded.draw).toBe(true);
    expect(worded.title).toBe('Choose a special ability');
    expect(worded.dice).toBe('1d42');
    expect(worded.options[0]).toEqual({
      id: 'fitd-scoundrel:special-abilities.a-little-something-on-the-side',
      label: 'A Little Something on the Side',
    });
  });

  it('words written and added options of a choice step', () => {
    const cutter: CharacterDoc = {
      specVersion: '0.1.0',
      id: 'kit',
      packs: [{ id: 'fitd-scoundrel', version: '0.3.1' }],
      values: {
        'fitd-scoundrel:stress.current': 3,
        'fitd-scoundrel:ratings.skirmish': 2,
      },
      choices: {
        'special-abilities': [{ option: 'fitd-scoundrel:special-abilities.battleborn' }],
      },
    };
    const result = paused(
      startAction(
        ruleset,
        cutter,
        {
          action: { id: 'fitd-scoundrel:action-roll' },
          params: { rating: 'fitd-scoundrel:ratings.skirmish' },
          situational: { 'fitd-scoundrel:bonusDie': 'push' },
          // oxlint-disable-next-line unicorn/no-thenable
          policy: { rules: [{ kind: 'choice', tags: ['push-cost'], then: 'pause' }] },
        },
        diceFrom([2, 4, 6]),
      ),
    );
    expect(describeNeed(ruleset, text, result.needs)).toEqual({
      title: 'How do you pay for pushing yourself?',
      options: [
        { id: 'stress', label: 'Take 2 stress per push' },
        {
          id: 'fitd-scoundrel:special-abilities.battleborn#special-armor',
          label: 'Mark special armor instead of stress (Battleborn: pushing while fighting)',
        },
      ],
      fields: [],
    });
  });

  it('words a pick over pending choices by the choice asked', () => {
    expect(text.choicePrompt({ owner: 'fitd-scoundrel:rules', id: 'trauma' })).toBe(
      'Choose a trauma condition for each trauma',
    );
    expect(text.option('#done')).toBe('Done');
  });
});

describe('Fate', () => {
  const { ruleset, text } = load('fate/core');

  it("names a parameter error's parameter by its label", () => {
    const mara = parse(
      readFileSync(join(root, 'examples', 'characters', 'fate-mara.yaml'), 'utf8'),
    ) as CharacterDoc;
    const result = startAction(ruleset, mara, {
      action: { id: 'fate-core:skill-roll' },
      params: { action: 'overcome', helpers: -1 },
    });
    if (!('errors' in result) || 'status' in result) throw new Error(JSON.stringify(result));
    const [error] = result.errors;
    expect(error).toMatchObject({
      code: 'out-of-range',
      data: { target: 'helpers', action: 'fate-core:skill-roll' },
    });
    expect(text.error(error!)).toBe('"Helpers (+1 each)" must be at least 0.');
    expect(
      text.error({
        code: 'missing-param',
        data: { param: 'action', action: 'fate-core:skill-roll' },
      }),
    ).toBe('The action needs "Action".');
    expect(
      text.error({
        code: 'invalid-option',
        data: { param: 'action', option: 'zzz', action: 'fate-core:skill-roll' },
      }),
    ).toBe('"zzz" is not an option for "Action".');
    expect(text.error({ code: 'invalid-option', data: { option: 'zzz' } })).toBe(
      '"zzz" is not an option for this choice.',
    );
  });

  it('words Fate dice and the ladder', () => {
    const mara = parse(
      readFileSync(join(root, 'examples', 'characters', 'fate-mara.yaml'), 'utf8'),
    ) as CharacterDoc;
    const need = paused(
      startAction(ruleset, mara, {
        action: { id: 'fate-core:skill-roll' },
        params: { action: 'overcome' },
        policy: { dice: 'pause' },
      }),
    ).needs;
    const worded = describeNeed(ruleset, text, need);
    expect(worded.title).toBe('Roll'); // actions.skill-roll.steps.roll.name
    expect(worded.dice).toBe('4dF');
    expect(worded.targets?.slice(0, 2)).toEqual([
      { band: 'legendary', name: 'Legendary (+8)', condition: '8 or higher' },
      { band: 'epic', name: 'Epic (+7)', condition: 'exactly 7' },
    ]);
    // A band that holds whatever the roll: no tests, no text.
    expect(worded.targets?.at(-1)).toEqual({ band: 'terrible', name: 'Terrible (−2)' });
  });

  it("words an overcome's dice against a known opposition", () => {
    const mara = parse(
      readFileSync(join(root, 'examples', 'characters', 'fate-mara.yaml'), 'utf8'),
    ) as CharacterDoc;
    const need = paused(
      startAction(ruleset, mara, {
        action: { id: 'fate-core:overcome' },
        params: { skill: 'fate-core:skills.athletics', opposition: 2 },
        policy: { dice: 'pause' },
      }),
    ).needs;
    const worded = describeNeed(ruleset, text, need);
    expect(worded.targets?.map((t) => t.band)).toEqual(['style', 'succeed', 'tie', 'fail']);
    expect(worded.targets?.find((t) => t.success)).toEqual({
      band: 'succeed',
      name: 'Succeed',
      success: true,
      condition: 'Beat 2',
    });
  });

  it("names an action a content type gives its items by the type's text", () => {
    expect(text.action('fate-core:stunts.psychologist#use')).toBe('Use stunt');
    expect(text.action('fate-core:advantages.advantage#invoke')).toBe('Invoke for free');
    expect(text.param('fate-core:consequences.consequence#recover', 'skill')).toBe(
      'Skill (treating yourself)',
    );
    expect(text.stepPrompt({ action: 'fate-core:stunts.psychologist#use', step: 'spend' })).toBe(
      'Use stunt',
    );
  });
});

describe('orc-2e', () => {
  const { ruleset, text } = load('orc/2e');

  it('names a Lore the player names', () => {
    const sheet = computeSheet(ruleset, {
      specVersion: '0.1.0',
      id: 'urchin',
      packs: [{ id: 'orc-2e', version: '0.4.1' }],
      values: { 'orc-2e:skills.lore.custom1.subject': 'Absalom' },
      features: [{ id: 'background', item: 'orc-2e:backgrounds.street-urchin' }],
    });
    const id = 'orc-2e:skills.lore.custom1.mod';
    expect(text.field(id, { name: sheet.values[id]?.name })).toBe('Absalom Lore');
    expect(text.field('orc-2e:skills.lore.custom2.mod')).toBe('Lore');
  });

  it("names a slot choice's issue by its prompt, with the slot's number", () => {
    const id = 'orc-2e:features.variants.automatic-bonus-progression/skill-potency-6';
    expect(text.issue({ code: 'too-many-picks', id, data: { max: 1 } })).toBe(
      'Skill potency (level 6): too many options are picked (at most 1).',
    );
  });

  it('keeps a variant group with only its standard copy hidden while the variant is off', () => {
    const ren = parse(
      readFileSync(join(root, 'examples', 'characters', 'orc-ren.yaml'), 'utf8'),
    ) as CharacterDoc;
    const group = computeSheet(ruleset, ren).groups.find((g) => g.id === 'variant-features');
    expect(group?.items?.length).toBeGreaterThan(0);
    expect(group?.shown).toBe(false);
  });

  it("names an option a content type adds by the type's text", () => {
    expect(text.option('orc-2e:staves.staff-of-healing#rank1')).toBe('1 charge from the staff');
    expect(text.option('orc-2e:wands.magic-wand-1st-rank-spell#cast')).toBe(
      "The wand's daily casting",
    );
  });
});

describe('keys and fallbacks', () => {
  const { text, spec } = load('mothership/1e');

  it('builds step keys from the defining action and the last path segment', () => {
    expect(keys.stepKey({ action: 'mothership-1e:panic-check', step: 'panic/panic' })).toEqual({
      pack: 'mothership-1e',
      key: 'actions.panic-check.steps.panic.prompt',
    });
    expect(keys.stepId('saves[1]')).toBe('saves');
    expect(keys.tagKey('p:save.int')).toEqual({ pack: 'p', key: 'tags.save.int.name' });
    expect(keys.tagKey('save.int', 'p')).toEqual({ pack: 'p', key: 'tags.save.int.name' });
    expect(keys.actionRoot('p:features.x#go')).toEqual({ pack: 'p', key: 'features.x.actions.go' });
    expect(keys.addedOptionKey('p:items.a#b')).toEqual({
      pack: 'p',
      key: 'items.a.options.b.name',
    });
  });

  it('falls back to any language the bundle holds', () => {
    const de = createText({
      languages: ['de'],
      packs: {
        de: { 'mothership-1e': { 'classes.marine.name': 'Marinesoldat' } },
        en: { 'mothership-1e': { 'classes.android.name': 'Android' } },
      },
      spec: { en: spec },
    });
    expect(de.content('mothership-1e:classes.marine')).toBe('Marinesoldat');
    expect(de.content('mothership-1e:classes.android')).toBe('Android');
    expect(de.content('mothership-1e:classes.nobody')).toBe('mothership-1e:classes.nobody');
    expect(de.option('#done')).toBe('Done');
  });

  it('words dice modifiers and joins items', () => {
    expect(
      text.dice([
        { kind: 'dice', count: 2, sides: 20, modifiers: [{ type: 'keepHighest', count: 1 }] },
        { kind: 'flat', count: undefined, sides: undefined },
        { kind: 'dice', count: 1, sides: 4, sign: -1 },
      ] as never),
    ).toBe('2d20, keep highest - 1d4');
    expect(
      text.dice([
        {
          count: 5,
          sides: 6,
          modifiers: [
            { type: 'explode' },
            { type: 'reroll', compare: '<=', target: 2 },
            { type: 'dropLowest', count: 2 },
          ],
        },
      ]),
    ).toBe('5d6, exploding on 6, reroll 2 or lower, drop lowest 2');
  });

  it('words a roll made more than once', () => {
    const dice = [{ kind: 'dice', count: 2, sides: 6 }] as never;
    expect(text.dice(dice, { times: 2, keep: 'low' })).toBe(
      '2d6, rolled twice, keep the lower total',
    );
    expect(text.dice(dice, { times: 3, keep: 'high' })).toBe(
      '2d6, rolled 3 times, keep the highest total',
    );
  });

  it('leaves out a keep or drop that cannot change the roll', () => {
    // A FitD pool of one die: keeping the highest of one is the die.
    expect(
      text.dice([{ count: 1, sides: 6, modifiers: [{ type: 'keepHighest', count: 1 }] }]),
    ).toBe('1d6');
    expect(text.dice([{ count: 2, sides: 6, modifiers: [{ type: 'keepLowest', count: 2 }] }])).toBe(
      '2d6',
    );
    expect(text.dice([{ count: 3, sides: 6, modifiers: [{ type: 'dropLowest', count: 0 }] }])).toBe(
      '3d6',
    );
    // Zero dice rolls two and keeps the lowest: that keep counts.
    expect(text.dice([{ count: 2, sides: 6, modifiers: [{ type: 'keepLowest', count: 1 }] }])).toBe(
      '2d6, keep lowest',
    );
    // Explosions add dice, so a keep counts even on one die.
    expect(
      text.dice([
        {
          count: 1,
          sides: 6,
          modifiers: [{ type: 'explode' }, { type: 'keepHighest', count: 1 }],
        },
      ]),
    ).toBe('1d6, exploding on 6, keep highest');
  });

  it('words a roll summary by the spec’s comparisons without pack text', () => {
    expect(
      text.rollTargets({
        bandSet: 'mothership-1e:nothing',
        bands: [
          {
            band: 'hit',
            when: 'roll.total >= 10 && roll.total < 20',
            tests: [
              { of: 'roll.total', compare: 'ge', value: 10 },
              { of: 'roll.total', compare: 'lt', value: 20 },
            ],
          },
        ],
        flags: {},
      }),
    ).toEqual([{ band: 'hit', name: 'hit', condition: '10 or higher and under 20' }]);
  });

  it('falls back to the choice ID for a missing prompt, and words no condition for a band that compares nothing', () => {
    expect(text.choicePrompt({ owner: 'mothership-1e:rules', id: 'no-such-choice' })).toBe(
      'no-such-choice',
    );
    expect(
      text.rollTargets({
        bandSet: 'mothership-1e:check',
        bands: [{ band: 'success', when: 'true', tests: [] }],
        flags: {},
      }),
    ).toEqual([{ band: 'success', name: text.band('mothership-1e:check', 'success') }]);
  });
});

describe('FitD standard copies', () => {
  const { ruleset, text } = load('fitd/scoundrel');

  it('names a standard copy the file has not saved by its item', () => {
    // Alchemist's starting formula is a standard copy (crafting.yaml); a file that changed
    // nothing saves none, so a step over the copies offers instance IDs the file doesn't list.
    const worded = describeNeed(
      ruleset,
      text,
      {
        kind: 'choice',
        action: 'fitd-scoundrel:craft-design',
        step: 'design',
        options: ['fitd-scoundrel-designs-alchemical'],
      } as never,
      { character: { specVersion: '0.1.0', id: 'kit', packs: [] } as never },
    );
    expect(worded.options).toEqual([
      { id: 'fitd-scoundrel-designs-alchemical', label: 'Alchemical formula' },
    ]);
  });
});

/** A small seeded dice function: the same faces for a seed on every run. */
const seeded = (seed: number) => {
  let s = seed;
  const next = () => ((s = (s * 1103515245 + 12345) % 2147483648), s / 2147483648);
  return (count: number, sides: number | 'F') =>
    Array.from({ length: count }, () =>
      sides === 'F' ? Math.floor(next() * 3) - 1 : 1 + Math.floor(next() * sides),
    );
};

describe('copies a paused run added (#301)', () => {
  const { ruleset, text } = load('awn/core');

  it('names the gear a guided start rolled, with no character', () => {
    const blank = {
      specVersion: '0.1.0',
      id: 'new',
      packs: [],
      creating: true,
    } as unknown as CharacterDoc;
    let found: ReturnType<typeof paused> | undefined;
    for (let seed = 1; seed <= 300 && !found; seed++) {
      const result = startAction(
        ruleset,
        blank,
        {
          action: { id: 'awn-core:create-character' },
          // oxlint-disable-next-line unicorn/no-thenable
          policy: { rules: [{ kind: 'choice', step: 'readyGear', then: 'pause' }] },
        },
        seeded(seed) as never,
      );
      if ('status' in result && result.status === 'paused') found = result;
    }
    const needs = found!.needs;
    expect(needs.step).toBe('readyGear');
    // The paused state holds the inputs, not the run's changes: the rolled gear isn't there.
    expect((found!.state as { character: CharacterDoc }).character.inventory ?? []).toEqual([]);
    const worded = describeNeed(ruleset, text, needs);
    expect(worded.options.length).toBeGreaterThan(0);
    for (const option of worded.options) {
      expect(option.label).not.toBe(option.id);
      expect(option.label).toBe(text.content(needs.copies![option.id]!.item));
    }
    expect(worded.title).toBe('Ready gear (over the Stowed limit)');
  });

  it('names a copy by its saved name, else its item with its templates', () => {
    const worded = describeNeed(ruleset, text, {
      kind: 'choice',
      action: 'awn-core:create-character',
      step: 'readyGear',
      options: ['bag-1', 'torch-1'],
      copies: {
        'bag-1': { item: 'awn-core:gear.sleeping-bag', name: 'Old faithful' },
        'torch-1': { item: 'awn-core:gear.torch' },
      },
    });
    expect(worded.options).toEqual([
      { id: 'bag-1', label: 'Old faithful' },
      { id: 'torch-1', label: 'Torch' },
    ]);
  });
});

describe('codes never reach players bare', () => {
  const { ruleset, text } = load('fitd/scoundrel');

  it('words a removed item, passed as an error or as an issue, and a code without text', () => {
    const sheet = computeSheet(ruleset, {
      specVersion: '0.1.0',
      id: 'old',
      packs: [{ id: 'fitd-scoundrel', version: '0.3.1' }],
      features: [{ id: 'gone', item: 'fitd-scoundrel:removed.thing' }],
    });
    const error = sheet.errors.find((e) => e.code === 'unknown-id');
    expect(error).toBeDefined();
    const worded = text.error(error!);
    expect(worded).toContain('no longer has');
    expect(text.issue(error as never)).toBe(worded);
    expect(text.issue({ code: 'not-a-code', data: {} } as never)).toBe('Something went wrong.');
  });

  it('falls back to errors.other when the data misses an argument', () => {
    expect(text.error({ code: 'not-owned', data: {} })).toBe('Something went wrong.');
  });

  it("falls back to the error's own message before errors.other", () => {
    const message = '"x" is not a value of the family skill';
    expect(text.error({ code: 'no-such-key', data: { message } })).toBe(message);
    expect(text.error({ code: 'not-a-code', data: { message } })).toBe(message);
    expect(text.issue({ code: 'not-a-code', data: { message: ' ' } } as never)).toBe(
      'Something went wrong.',
    );
    expect(text.error({ code: 'no-such-key', data: { key: 'x', family: 'skill', message } })).toBe(
      'A formula refers to "x", which is not there.',
    );
  });
});

describe('Mörk Borg tests', () => {
  const { ruleset, text } = load('mork-borg/core');

  it('shows an applied boon in its own group', () => {
    const agnes = parse(
      readFileSync(join(root, 'examples', 'characters', 'mork-borg-agnes.yaml'), 'utf8'),
    ) as CharacterDoc;
    const sheet = computeSheet(ruleset, {
      ...agnes,
      applied: [{ id: 'clarity', source: 'mork-borg-core:boons.clarity' }],
    });
    expect(sheet.groups.find((g) => g.id === 'boons')?.items).toMatchObject([{ entry: 'clarity' }]);
    expect(text.message('mork-borg-core', 'groups.boons.label')).toBe('Boons');
  });

  it('marks the band a test needs, not the crit listed first', () => {
    const agnes = parse(
      readFileSync(join(root, 'examples', 'characters', 'mork-borg-agnes.yaml'), 'utf8'),
    ) as CharacterDoc;
    const need = paused(
      startAction(ruleset, agnes, {
        action: { id: 'mork-borg-core:test' },
        params: { ability: 'mork-borg-core:abilities.strength', dr: 12 },
        policy: { dice: 'pause' },
      }),
    ).needs;
    const targets = describeNeed(ruleset, text, need).targets ?? [];
    expect(targets[0]?.band).toBe('crit');
    expect(targets.filter((t) => t.success)).toEqual([
      { band: 'success', name: 'Success', success: true, condition: 'DR 12 or higher' },
    ]);
  });
});

describe('error text by its data', () => {
  const { ruleset, text } = load('mork-borg/core');
  const target = 'mork-borg-core:hp.max';

  it('words a range with one bound or both', () => {
    expect(text.error({ code: 'out-of-range', data: { target, min: 1 } })).toBe(
      '"Maximum HP" must be at least 1.',
    );
    expect(text.error({ code: 'out-of-range', data: { target, max: 5 } })).toBe(
      '"Maximum HP" must be at most 5.',
    );
    expect(text.error({ code: 'out-of-range', data: { target, min: 1, max: 5 } })).toBe(
      '"Maximum HP" must be between 1 and 5.',
    );
    expect(text.error({ code: 'out-of-range', data: { target, min: 1, max: 1 } })).toBe(
      '"Maximum HP" must be exactly 1.',
    );
  });

  it("names an enum's values, joined as alternatives", () => {
    const mork = parse(
      readFileSync(join(root, 'examples', 'characters', 'mork-borg-agnes.yaml'), 'utf8'),
    ) as CharacterDoc;
    const result = startAction(ruleset, mork, {
      action: { id: 'mork-borg-core:rest' },
      params: { length: 'nap' },
    });
    if (!('errors' in result) || 'status' in result) throw new Error(JSON.stringify(result));
    const [error] = result.errors;
    expect(error).toMatchObject({ code: 'wrong-type', data: { values: ['short', 'long'] } });
    expect(text.error(error!)).toBe('"Rest length" must be Short rest or Night\'s rest.');
    expect(
      text.error({ code: 'wrong-type', data: { target: 'kind', values: ['a', 'b', 'c'] } }),
    ).toBe('"kind" must be a, b, or c.');
  });

  it("names an item's action parameter by its label", () => {
    const action = 'mork-borg-core:classes.fanged-deserter#bite';
    expect(
      text.error({ code: 'wrong-type', data: { target: 'dr', expected: 'integer', action } }),
    ).toBe('"Difficulty rating (DR)" needs a value of type integer.');
    expect(text.error({ code: 'missing-param', data: { param: 'gone', action } })).toBe(
      'The action needs "gone".',
    );
  });

  it('words each safety limit', () => {
    expect(text.error({ code: 'safety-limit-exceeded', data: { limit: 'maxOverflowChain' } })).toBe(
      'Too many overflows from one change.',
    );
    expect(text.error({ code: 'safety-limit-exceeded', data: { limit: 'maxNew' } })).toBe(
      'A safety limit was reached (maxNew).',
    );
  });

  it('words a family key that is not there', () => {
    const awn = load('awn/core');
    const error = { code: 'no-such-key', data: { key: 'x', family: 'skill' } };
    expect(awn.text.error(error)).toBe('A formula refers to "x", which is not there.');
  });
});

describe('prerequisite text', () => {
  const spec = load('mothership/1e').spec;
  const text = createText({
    languages: ['en'],
    packs: {
      en: {
        p: {
          'feats.terrain-scout.name': 'Terrain Scout',
          'feats.terrain-scout.prerequisites.dedication': 'Scout Dedication',
          'feats.asi.choices.increase.options.str.name': 'Strength',
          'feats.asi.choices.increase.options.str.prerequisites.max': 'Strength below 20',
        },
      },
    },
    spec: { en: spec },
  });

  it("wraps the requirement with its owner's name", () => {
    expect(
      text.issue({ code: 'prerequisite-not-met', id: 'p:feats.terrain-scout/dedication' } as never),
    ).toBe('Terrain Scout requires: Scout Dedication');
    expect(
      text.issue({ code: 'prerequisite-not-met', id: 'p:feats.asi/increase/str/max' } as never),
    ).toBe('Strength requires: Strength below 20');
    expect(text.issue({ code: 'prerequisite-not-met', id: 'p:feats.other/missing' } as never)).toBe(
      'A requirement is not met.',
    );
  });
});

describe('FitD crew factions', () => {
  const { ruleset, text } = load('fitd/crew');

  it("names a cohort's state values by its type's text", () => {
    const gang = 'fitd-crew:cohorts.gang';
    const cohort = 'fitd-crew:cohort';
    expect(text.stateValue(gang, 'gangType', 'rooks', cohort)).toBe('Rooks');
    expect(text.stateValue(gang, 'extraGangType', 'none', cohort)).toBe('None');
    expect(text.stateValue(gang, 'gangType', 'unknown', cohort)).toBe('unknown');
    // The type from the bundle's `content`.
    expect(`${text.state(gang, 'gangType')}: ${text.stateValue(gang, 'gangType', 'thugs')}`).toBe(
      'Type: Thugs',
    );
    expect(text.state(gang, 'nothing')).toBe('nothing');
    expect(keys.stateValueKey(gang, 'gangType', 'rooks')).toEqual({
      pack: 'fitd-crew',
      key: 'cohorts.gang.state.gangType.values.rooks.name',
    });
  });
  const faction = 'fitd-crew:factions.faction';

  it("names a faction copy by the GM's label", () => {
    // Seize a claim's "the faction it was taken from" offers faction copies: each by its label.
    const worded = describeNeed(
      ruleset,
      text,
      {
        kind: 'choice',
        action: 'fitd-crew:seize-claim',
        step: 'from',
        options: ['sashes', 'lampblacks', 'unnamed'],
      } as never,
      {
        character: {
          specVersion: '0.1.0',
          id: 'ravens',
          packs: [],
          features: [
            { id: 'sashes', item: faction, state: { label: 'The Red Sashes' } },
            { id: 'lampblacks', item: faction, state: { label: 'The Lampblacks' } },
            { id: 'unnamed', item: faction },
          ],
        } as never,
      },
    );
    expect(worded.options.map((o) => o.label)).toEqual([
      'The Red Sashes',
      'The Lampblacks',
      text.content(faction),
    ]);
    expect(text.copy({ item: faction, name: ' ' })).toBe(text.content(faction));
  });

  it("names a rules-level choice's too-many-picks issue by its prompt", () => {
    const ravens = parse(
      readFileSync(join(root, 'examples', 'characters', 'fitd-crew-ravens.yaml'), 'utf8'),
    ) as CharacterDoc;
    // Rigging's two kinds stay picked after its box is unmarked.
    const doc = {
      ...ravens,
      choices: { ...ravens.choices, rigging: [{ option: 'tools' }, { option: 'weapons' }] },
    } as CharacterDoc;
    const issue = computeSheet(ruleset, doc).issues.find((i) => i.code === 'too-many-picks');
    expect(issue).toMatchObject({ id: 'fitd-crew:rules/rigging', data: { max: 0 } });
    expect(text.issue(issue!)).toBe(
      'Choose two kinds of item for the Rigging: too many options are picked (at most 0).',
    );
    // A choice without a prompt keeps the plain text.
    expect(
      text.issue({ code: 'too-many-picks', id: 'fitd-crew:rules/nothing', data: { max: 1 } }),
    ).toBe('Too many options are picked (at most 1).');
  });
});

const band = (value: number, tallies?: string[]) => ({
  kind: 'flat' as const,
  value,
  source: { type: 'bandSet' as const, id: 'p:power' },
  tags: [],
  ...(tallies ? { tallies } : {}),
});

describe('roll parts', () => {
  const spec = load('mothership/1e').spec;
  const text = createText({
    languages: ['en'],
    packs: { en: { p: { 'tallies.edges.name': 'edge', 'tallies.banes.name': 'bane' } } },
    spec: { en: spec },
  });

  it('words dice and flat items with their sign', () => {
    const source = { type: 'rules' as const, id: 'p:test' };
    expect(text.rollPart({ kind: 'dice', count: 2, sides: 10, source, tags: [] })).toBe('2d10');
    expect(text.rollPart({ kind: 'dice', count: 1, sides: 4, sign: -1, source, tags: [] })).toBe(
      '-1d4',
    );
    expect(text.rollPart({ kind: 'flat', value: 5, source, tags: [] })).toBe('+5');
    expect(text.rollPart({ kind: 'flat', value: -2, source, tags: [] })).toBe('-2');
  });

  it("names a band set item's tallies", () => {
    expect(text.rollPart(band(2, ['edges']))).toBe('+2 (edge)');
    expect(text.rollPart(band(-2, ['banes']))).toBe('-2 (bane)');
    expect(text.rollPart(band(2, ['edges', 'banes']))).toBe('+2 (edge and bane)');
    expect(text.rollPart(band(2, ['autoTier1']))).toBe('+2 (autoTier1)');
    expect(text.rollPart(band(2))).toBe('+2');
  });
});

const power = (value: number, tallies: string[]) => ({
  ...band(value, tallies),
  source: { type: 'bandSet' as const, id: 'draw-steel-heroes:power' },
});

describe("Draw Steel's roll parts", () => {
  const { text } = load('draw-steel/heroes');

  it('names one edge or bane in the singular', () => {
    expect(text.rollPart(power(2, ['edges']))).toBe('+2 (edge)');
    expect(text.rollPart(power(-2, ['banes']))).toBe('-2 (bane)');
    // Two edges and a bane: net one edge, read from both tallies.
    expect(text.rollPart(power(2, ['edges', 'banes']))).toBe('+2 (edge and bane)');
  });
});

describe('values named by the content an action runs for', () => {
  const spec = load('mothership/1e').spec;
  const text = createText({
    languages: ['en'],
    packs: {
      en: {
        p: {
          'spells.hex.options.str.name': 'Strength',
          'spells.curse.options.str.name': 'Disadvantage with Strength',
          'actions.cast.options.dex.name': 'Dexterity',
        },
      },
    },
    spec: { en: spec },
  });

  it("takes the content's text first, then the action's", () => {
    expect(text.option('str', { action: 'p:cast', content: 'p:spells.hex' })).toBe('Strength');
    expect(text.option('str', { action: 'p:cast', content: 'p:spells.curse' })).toBe(
      'Disadvantage with Strength',
    );
    expect(text.option('dex', { action: 'p:cast', content: 'p:spells.hex' })).toBe('Dexterity');
    expect(keys.contentOptionKey('p:spells.hex', 'str')).toEqual({
      pack: 'p',
      key: 'spells.hex.options.str.name',
    });
  });

  it('reads needs.content in describeNeed', () => {
    const worded = describeNeed({ content: {}, fields: {} } as never, text, {
      kind: 'choice',
      action: 'p:cast',
      step: 'option',
      options: ['str'],
      content: 'p:spells.curse',
    });
    expect(worded.options).toEqual([{ id: 'str', label: 'Disadvantage with Strength' }]);
  });
});

describe('values an add-on adds to open enums', () => {
  const text = createText({
    languages: ['en'],
    packs: {
      en: {
        core: { 'types.weapon.fields.damageType.values.blunt.name': 'Blunt' },
        addon: {
          'types.weapon.fields.damageType.values.sonic.name': 'Sonic',
          'types.weapon.state.edge.values.humming.name': 'Humming',
          'fields.stance.values.floating.name': 'Floating',
        },
      },
    },
    spec: {},
    enumOrigins: {
      'core:types.weapon.fields.damageType': { sonic: 'addon' },
      'core:types.weapon.state.edge': { humming: 'addon' },
      'core:fields.stance': { floating: 'addon' },
    },
  });

  it("are named by the adding pack's text, under the enum's own key", () => {
    expect(text.value('core:weapon', 'damageType', 'sonic')).toBe('Sonic');
    expect(text.value('core:weapon', 'damageType', 'blunt')).toBe('Blunt');
    expect(text.fieldValue('core:stance', 'floating')).toBe('Floating');
    expect(text.stateValue('core:weapons.club', 'edge', 'humming', 'core:weapon')).toBe('Humming');
    expect(text.fieldValue('core:stance', 'lofty')).toBe('lofty');
  });
});

describe('options an add-on adds to a choice', () => {
  const text = createText({
    languages: ['en'],
    packs: {
      en: {
        core: { 'classes.warden.choices.knack.options.tracking.name': 'Tracking' },
        addon: {
          'classes.warden.choices.knack.options.hexing.name': 'Hexing',
          'rules.choices.boon.options.grace.name': 'Grace',
          'rules.options.meditate.name': 'Meditate',
        },
      },
    },
    spec: {},
    optionOrigins: {
      'core:classes.warden/knack': { hexing: 'addon' },
      'core:rules/boon': { grace: 'addon' },
    },
  });

  it("are named by the adding pack's text, under the choice's own key", () => {
    const knack = { owner: 'core:classes.warden', id: 'knack' };
    expect(text.option('tracking', { choice: knack })).toBe('Tracking');
    expect(text.option('hexing', { choice: knack })).toBe('Hexing');
    expect(text.option('grace', { choice: { owner: 'core:rules', id: 'boon' } })).toBe('Grace');
    expect(text.option('addon:rules#meditate')).toBe('Meditate');
  });
});

describe("an added option's prerequisite", () => {
  const text = createText({
    languages: ['en'],
    packs: {
      en: {
        addon: {
          'classes.warden.choices.knack.options.hexing.name': 'Hexing',
          'classes.warden.choices.knack.options.hexing.prerequisites.wits': 'Wits 2 or more',
        },
      },
    },
    spec: { en: load('mothership/1e').spec },
    optionOrigins: { 'core:classes.warden/knack': { hexing: 'addon' } },
  });

  it("is read from the adding pack's text", () => {
    expect(
      text.issue({
        code: 'prerequisite-not-met',
        id: 'core:classes.warden/knack/hexing/wits',
      } as never),
    ).toBe('Hexing requires: Wits 2 or more');
  });
});

describe("values an add-on adds to parameters, items' state and families", () => {
  const text = createText({
    languages: ['en'],
    packs: {
      en: {
        core: {
          'actions.strike.params.mode.values.quick.name': 'Quick',
          'weapons.club.state.grip.name': 'Grip',
          'weapons.club.state.grip.values.one.name': 'One-handed',
          'actions.pick-ward.options.fire.name': 'Fire',
        },
        addon: {
          'actions.strike.params.mode.values.feint.name': 'Feint',
          'weapons.club.state.grip.values.none.name': 'Bare',
          'actions.pick-ward.options.storm.name': 'Storm',
        },
      },
    },
    spec: {},
    enumOrigins: {
      'core:actions.strike.params.mode': { feint: 'addon' },
      'core:weapons.club.state.grip': { none: 'addon' },
    },
    familyOrigins: { 'core:ward': { storm: 'addon' } },
  });

  it("are named by the adding pack's text, under the core's own key", () => {
    expect(text.paramValue('core:strike', 'mode', 'feint')).toBe('Feint');
    expect(text.paramValue('core:strike', 'mode', 'quick')).toBe('Quick');
    expect(text.stateValue('core:weapons.club', 'grip', 'none')).toBe('Bare');
    expect(text.stateValue('core:weapons.club', 'grip', 'one')).toBe('One-handed');
    expect(text.state('core:weapons.club', 'grip')).toBe('Grip');
    expect(text.option('storm', { action: 'core:pick-ward' })).toBe('Storm');
    expect(text.option('fire', { action: 'core:pick-ward' })).toBe('Fire');
    expect(text.option('gale', { action: 'core:pick-ward' })).toBe('gale');
  });
});

describe('option descriptions', () => {
  const text = createText({
    languages: ['en'],
    packs: {
      en: {
        core: {
          'careers.agent.choices.incident.options.betrayed.name': 'Betrayed',
          'careers.agent.choices.incident.options.betrayed.description':
            'Your handler sold you out.',
        },
        addon: {
          'careers.agent.choices.incident.options.framed.description': 'You took the fall.',
        },
      },
    },
    spec: {},
    optionOrigins: { 'core:careers.agent/incident': { framed: 'addon' } },
  });
  const incident = { owner: 'core:careers.agent', id: 'incident' };

  it("reads an inline option's description, from the adding pack for an added option", () => {
    expect(text.optionDescription(incident, 'betrayed')).toBe('Your handler sold you out.');
    expect(text.optionDescription(incident, 'framed')).toBe('You took the fall.');
    expect(text.optionDescription(incident, 'lost')).toBeUndefined();
  });
});

describe('parameters a params effect adds', () => {
  const text = createText({
    languages: ['en'],
    packs: {
      en: {
        core: {
          'abilities.hurl.params.element.name': 'Element',
          'abilities.hurl.params.element.values.fire.name': 'Fire',
          'rules.params.rested.name': 'Rested',
          'actions.use.name': 'Use',
        },
      },
    },
    spec: { en: load('mothership/1e').spec },
  });

  it('are named by the content that adds them, as describeAction gives it', () => {
    expect(text.addedParam('core:abilities.hurl', 'element')).toBe('Element');
    expect(text.addedParamValue('core:abilities.hurl', 'element', 'fire')).toBe('Fire');
    expect(text.addedParam('core:rules', 'rested')).toBe('Rested');
    expect(text.addedParam('core:rules', 'other')).toBe('other');
    expect(keys.addedParamKey('core:types.ability', 'element', 'description')).toEqual({
      pack: 'core',
      key: 'types.ability.params.element.description',
    });
  });

  it("name a parameter error by the adding content's text", () => {
    const message = text.error({
      code: 'missing-param',
      data: { param: 'element', action: 'core:use', addedBy: 'core:abilities.hurl' },
    } as never);
    expect(message).toContain('Element');
  });
});
