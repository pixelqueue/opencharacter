import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateRepo } from './index.ts';

const pack = fileURLToPath(
  new URL('../../packages/spec/tests/packs/test-action-params', import.meta.url),
);

/** The suite's action-params pack as a repo, with `edit` applied to its files. */
function validate(edit: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ocf-validate-params-'));
  try {
    const dir = join(root, 'packs', 'test', 'action-params');
    cpSync(pack, dir, { recursive: true });
    for (const [file, text] of Object.entries(edit)) writeFileSync(join(dir, file), text);
    mkdirSync(join(root, 'characters'));
    const { reporter } = validateRepo(root, {
      packs: join(root, 'packs'),
      characters: join(root, 'characters'),
      exports: join(root, 'exports'),
      pending: new Map(),
    });
    return {
      errors: reporter.errors.map((e) => e.message),
      warnings: reporter.warnings.map((w) => w.message),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** A rules file with one action whose choice step recommends `#done`. */
const step = (repeat: string) =>
  [
    'actions:',
    '  - id: pick',
    '    results: [done]',
    '    steps:',
    '      - id: choose',
    '        kind: choice',
    '        options: [{ id: a }]',
    ...(repeat ? [`        ${repeat}`] : []),
    `        recommend: "'#done'"`,
    `      - { id: result, kind: outcome, result: "'done'" }`,
  ].join('\n');

const warned = (r: { warnings: string[] }) => r.warnings.filter((m) => m.includes('#done'));

const added = (errors: string[]) => errors.filter((m) => m.startsWith('invalid-added-param'));

describe('pnpm validate on params effects, computed action tags and a use with available', () => {
  it('accepts the pack', () => {
    expect(validate()).toEqual({ errors: [], warnings: [] });
  });

  it("needs each added parameter's text, and its enum values'", () => {
    const { errors } = validate({
      'content/abilities/hurl-element.yaml': [
        'id: abilities.hurl-element',
        'type: ability',
        'effects:',
        '  - target: { actions: [ability], from: self }',
        '    op: params',
        '    value:',
        '      shape: { type: enum, values: [cone, line], default: cone }',
      ].join('\n'),
    });
    expect(errors.filter((m) => m.includes('abilities.hurl-element.params.shape'))).toHaveLength(3);
  });

  it("rejects from: self on the rules' params effects", () => {
    const { errors } = validate({
      'rules/extra.yaml': [
        'effects:',
        '  - target: { actions: [turn], from: self }',
        '    op: params',
        '    value: { rested: { type: boolean, default: false } }',
      ].join('\n'),
    });
    expect(errors.some((m) => m.includes('from: self'))).toBe(true);
  });

  it('reports the conflicting added parameters loadRuleset reports', () => {
    // Another declaration of psi-boost's `boost`, over a tag actions carry only through formulas.
    const { errors } = validate({
      'content/features/surge-boost.yaml': [
        'id: features.surge-boost',
        'type: feature',
        'effects:',
        '  - target: { actions: [kw.psionic] }',
        '    op: params',
        '    value:',
        '      boost: { type: integer, default: 0 }',
      ].join('\n'),
    });
    expect(added(errors)).toEqual([
      'invalid-added-param: test-action-params:features.surge-boost and test-action-params:features.psi-boost both add the parameter "boost", declared differently.',
    ]);
    // Another ability's `from: self` element, with its own values: never on one run.
    const own = validate({
      'content/abilities/mind-spike.yaml': [
        'id: abilities.mind-spike',
        'type: ability',
        'tags: [kw.psionic]',
        'fields: { usage: maneuver, damage: 2 }',
        'effects:',
        '  - target: { actions: [ability], from: self }',
        '    op: params',
        '    value:',
        '      element: { type: enum, values: [psychic], default: psychic }',
      ].join('\n'),
    });
    expect(added(own.errors)).toEqual([]);
  });

  it('rejects a derived parameter given by a use or an action step, and a formula off a parameter', () => {
    const { errors } = validate({
      'rules/extra.yaml': [
        'actions:',
        '  - id: spend',
        '    params:',
        '      n: { type: integer, default: 0 }',
        '      cost: { type: integer, formula: params.n * 2 }',
        '    steps: [{ id: done, kind: outcome, result: "\'done\'" }]',
        '    results: [done]',
        '  - id: twice',
        '    steps: [{ id: again, kind: action, use: spend, params: { cost: 1 } }]',
        'contentTypes:',
        '  charm:',
        '    state:',
        '      uses: { type: integer, formula: 1 }',
        '    actions:',
        '      - { use: spend, params: { cost: 1 } }',
      ].join('\n'),
    });
    expect(errors.filter((m) => m.includes('derived'))).toEqual([
      expect.stringContaining('formula (a derived value) is for action parameters'),
      expect.stringContaining('parameter "cost" is derived'),
      expect.stringContaining('parameter "cost" is derived'),
    ]);
    expect(errors.filter((m) => m.includes('actions.twice') && m.includes('derived'))).toEqual([
      expect.stringContaining('parameter "cost" is derived'),
    ]);
  });

  it('warns about a recommend naming #done on a step that never offers it', () => {
    expect(warned(validate({ 'rules/extra.yaml': step('') }))).toHaveLength(1);
    expect(warned(validate({ 'rules/extra.yaml': step('repeat: { max: 1 }') }))).toEqual([]);
  });

  it('warns about a field in no display group once the pack has a fields group', () => {
    const layout = [
      'tags: [stat]',
      'fields:',
      '  listed: { type: integer, input: true }',
      '  tagged: { type: integer, input: true, tags: [stat] }',
      '  companion: { type: integer, input: true }',
      '  secret: { type: integer, input: true }',
      'display:',
      '  groups: [{ id: stats, members: { type: field, where: "\'stat\' in item.tags" } }]',
      '  fields:',
      '    listed: { groups: [stats], with: [{ field: companion, as: detail }] }',
      '    secret: { hidden: true }',
    ].join('\n');
    const ungrouped = validate({ 'rules/extra.yaml': layout }).warnings.filter((m) =>
      m.includes('in no display group'),
    );
    expect(ungrouped).toEqual([
      'field stamina: in no display group and not hidden, so it shows in "Other"',
      'field drama: in no display group and not hidden, so it shows in "Other"',
    ]);
  });

  it('warns about a held content type no content group lists, once the pack has one', () => {
    const layout = [
      'contentTypes:',
      '  rank: { grantOnly: true, copies: { max: 0 } }',
      '  talent: { grantOnly: true, copies: { max: 0 } }',
      'display:',
      '  groups:',
      '    - id: psionics',
      '      kind: content',
      `      members: { type: ability, where: "'kw.psionic' in item.tags" }`,
      '    - { id: conditions, kind: content, members: { type: condition, from: applied } }',
    ].join('\n');
    const unlisted = validate({
      'rules/extra.yaml': layout,
      'content/features/gifted.yaml': [
        'id: features.gifted',
        'type: feature',
        'choices: [{ id: talent, from: { type: talent } }]',
      ].join('\n'),
      'content/features/quick.yaml': 'id: features.quick\ntype: talent',
      'content/features/novice.yaml': 'id: features.novice\ntype: rank',
    }).warnings.filter((m) => m.includes('content display group'));
    expect(unlisted).toEqual([
      'content type ability: test-action-params:abilities.hurl-element in no content display group, so it shows in "Other"',
      'content type feature: held by characters but in no content display group, so it shows in "Other"',
      'content type talent: held by characters but in no content display group, so it shows in "Other"',
    ]);
  });
});
