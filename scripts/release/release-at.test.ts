import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildPacks } from '../build/index.ts';
import { releaseAt, releaseFromSource } from './index.ts';

// A pack whose rules, over several files, expand a family its dependency declares.
const repo = mkdtempSync(join(tmpdir(), 'ocf-release-at-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));
const write = (file: string, text: string) => {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), text);
};
const manifest = (id: string, deps = '') =>
  `id: ${id}\nversion: 0.1.0\nspecVersion: 0.4.0\nlicense: CC0-1.0\ndefaultLanguage: en\n${deps}`;
write('packs/test/base/pack.yaml', manifest('test-base'));
write(
  'packs/test/base/rules/core.yaml',
  'families:\n  stat: [might, wit]\nfields:\n  "stats.{stat}": { type: integer, input: true, default: 0 }\n',
);
write(
  'packs/test/base/i18n/en.yaml',
  'pack.name: Base\nfields.stats.might.name: Might\nfields.stats.wit.name: Wit\n',
);
write('packs/test/addon/pack.yaml', manifest('test-addon', 'dependencies:\n  test-base: ^0.1.0\n'));
write(
  'packs/test/addon/rules/a.yaml',
  'fields:\n  "bonus.{stat}": { type: integer, formula: "stats.{stat} + 1" }\n',
);
write(
  'packs/test/addon/rules/b.yaml',
  'fields:\n  luck: { type: integer, input: true, default: 0 }\n',
);
write(
  'packs/test/addon/i18n/en.yaml',
  'pack.name: Addon\nfields.bonus.might.name: Might bonus\nfields.bonus.wit.name: Wit bonus\nfields.luck.name: Luck\n',
);
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], {
    cwd: repo,
    encoding: 'utf8',
  });
git('init', '-q');
git('add', '-A');
git('commit', '-qm', 'release');
git('tag', '@opencharacter/test-addon@0.1.0');
const addonDir = join(repo, 'packs', 'test', 'addon');

describe('a release built from a git tag', { timeout: 60_000 }, () => {
  it('is the release built from the same source in the working tree', () => {
    const tagged = releaseAt(repo, '@opencharacter/test-addon@0.1.0', addonDir);
    const here = releaseFromSource(repo, addonDir);
    expect(Object.keys(tagged.rules.fields ?? {})).toEqual(['bonus.might', 'bonus.wit', 'luck']);
    expect(tagged).toEqual(here);
  });

  it('is the release pnpm build:packs builds', () => {
    const result = buildPacks(repo);
    expect(result.reporter.errors).toEqual([]);
    const built = result.built.find((p) => p.id === 'test-addon');
    const { formulas: _, ...release } = built!.release;
    expect(releaseAt(repo, '@opencharacter/test-addon@0.1.0', addonDir)).toEqual(release);
  });
});
