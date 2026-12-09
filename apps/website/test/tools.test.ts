import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import * as engine from '../../../packages/engine/src/index.ts';
import type { CharacterFile, PackRelease } from '../../../packages/engine/src/index.ts';
import { releaseAt } from '../../../scripts/release/index.ts';
import {
  CDN,
  createPackLoader,
  type FetchEvent,
  LISTING,
  PackLoadError,
  REGISTRY,
} from '../src/tools/packs.ts';
import { readCharacter, runUpgrade, targetChoices } from '../src/tools/upgrade.ts';

// The browser tools' pack loader and upgrade flow, with every request answered here: no network.

const root = fileURLToPath(new URL('../../..', import.meta.url));
const specText = parse(readFileSync(join(root, 'packages/spec/i18n/en.yaml'), 'utf8')) as Record<
  string,
  string
>;

type Answer = unknown | { status: number } | Error;

/** A fetch that answers from `files` by URL, and records every URL asked for. */
function fakeFetch(files: Record<string, Answer>) {
  const asked: string[] = [];
  const fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    const answer = files[url];
    if (answer instanceof Error) throw answer;
    if (answer === undefined) return new Response('Not found', { status: 404 });
    if (typeof answer === 'object' && answer !== null && 'status' in answer)
      return new Response('', { status: (answer as { status: number }).status });
    return new Response(JSON.stringify(answer), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

const registry = (id: string) => `${REGISTRY}/${encodeURIComponent(`@opencharacter/${id}`)}`;
const listing = (id: string) => `${LISTING}/@opencharacter/${id}`;
const offline = () => new TypeError('Failed to fetch');
const releaseUrl = (id: string, v: string) => `${CDN}/@opencharacter/${id}@${v}/dist/release.json`;
const textUrl = (id: string, v: string) => `${CDN}/@opencharacter/${id}@${v}/dist/i18n/en.json`;
const meta = (versions: string[], latest = versions.at(-1)) => ({
  versions: Object.fromEntries(versions.map((v) => [v, {}])),
  'dist-tags': { latest },
});

const manifest = (version: string, extra: Record<string, unknown> = {}) => ({
  id: 'test-tool',
  version,
  specVersion: '0.1.0',
  license: 'CC0-1.0',
  defaultLanguage: 'en',
  ...extra,
});

/** 1.0.0: a rope and Might. 2.0.0: the rope is a cord, Might is Strength, and a motto is required. */
const v1 = {
  manifest: manifest('1.0.0'),
  rules: {
    fields: { 'stats.might': { type: 'integer', input: true, default: 1, min: 0, max: 10 } },
    contentTypes: { gear: { carried: true } },
  },
  content: [{ id: 'gear.rope', type: 'gear' }],
} as unknown as PackRelease;
const v2 = {
  manifest: manifest('2.0.0'),
  rules: {
    fields: {
      'stats.strength': { type: 'integer', input: true, default: 1, min: 0, max: 10 },
      'stats.carry': { type: 'integer', formula: 'stats.strength * 5' },
    },
    contentTypes: { gear: { carried: true } },
    choices: [
      {
        id: 'motto',
        min: 1,
        max: 1,
        from: { options: [{ id: 'brave' }, { id: 'bold' }] },
      },
    ],
  },
  content: [{ id: 'gear.cord', type: 'gear' }],
  upgrades: [
    {
      pack: 'test-tool',
      from: '1.0.0',
      to: '2.0.0',
      steps: [
        { op: 'renameContent', from: 'gear.rope', to: 'gear.cord' },
        { op: 'renameField', from: 'stats.might', to: 'stats.strength' },
      ],
    },
  ],
} as unknown as PackRelease;
const text1 = {
  'pack.name': 'Test Tool',
  'gear.rope.name': 'Rope',
  'fields.stats.might.name': 'Might',
};
const text2 = {
  'pack.name': 'Test Tool',
  'gear.cord.name': 'Cord',
  'fields.stats.strength.name': 'Strength',
  'fields.stats.carry.name': 'Carrying capacity',
  'rules.choices.motto.prompt': 'Choose a motto',
};

const character = {
  specVersion: '0.1.0',
  id: 'hero',
  packs: [{ id: 'test-tool', version: '1.0.0' }],
  values: { 'test-tool:stats.might': 4 },
  inventory: [{ id: 'rope-1', item: 'test-tool:gear.rope' }],
};

const files = (): Record<string, Answer> => ({
  [registry('test-tool')]: meta(['0.0.0-stage', '1.0.0', '2.0.0']),
  [releaseUrl('test-tool', '1.0.0')]: v1,
  [releaseUrl('test-tool', '2.0.0')]: v2,
  [textUrl('test-tool', '1.0.0')]: text1,
  [textUrl('test-tool', '2.0.0')]: text2,
});

/** The error a promise fails with, which must be a PackLoadError. */
async function failure(promise: Promise<unknown>): Promise<PackLoadError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(PackLoadError);
  return error as PackLoadError;
}

describe('pack loader', () => {
  it('lists released versions, newest tag as latest, with one registry request', async () => {
    const { fetch, asked } = fakeFetch(files());
    const loader = createPackLoader({ fetch });
    const [a, b] = await Promise.all([loader.versions('test-tool'), loader.versions('test-tool')]);
    expect(a).toEqual({ id: 'test-tool', versions: ['1.0.0', '2.0.0'], latest: '2.0.0' });
    expect(b).toBe(a);
    expect(asked).toEqual([registry('test-tool')]);
  });

  it('fetches a release once from the CDN and reports progress', async () => {
    const { fetch, asked } = fakeFetch(files());
    const events: FetchEvent[] = [];
    const loader = createPackLoader({ fetch, onFetch: (e) => events.push(e) });
    const release = await loader.release('test-tool', '1.0.0');
    await loader.release('test-tool', '1.0.0');
    expect(release.manifest.version).toBe('1.0.0');
    expect(asked).toEqual([registry('test-tool'), releaseUrl('test-tool', '1.0.0')]);
    expect(events.map((e) => `${e.kind} ${e.pack}@${e.version ?? ''} ${e.state}`)).toEqual([
      'versions test-tool@ start',
      'versions test-tool@ done',
      'release test-tool@1.0.0 start',
      'release test-tool@1.0.0 done',
    ]);
  });

  it('names an unknown pack, an unpublished version, a bad release and a failed request', async () => {
    const answers = {
      ...files(),
      [registry('other')]: meta(['1.0.0']),
      [releaseUrl('other', '1.0.0')]: v1,
      [registry('offline')]: offline(),
      [listing('offline')]: offline(),
      [registry('busy')]: { status: 503 },
      [listing('busy')]: { status: 503 },
    };
    const { fetch, asked } = fakeFetch(answers);
    const loader = createPackLoader({ fetch });
    expect((await failure(loader.versions('nope'))).code).toBe('unknown-pack');
    const unpublished = await failure(loader.release('test-tool', '3.0.0'));
    expect(unpublished.code).toBe('version-not-published');
    expect(unpublished.message).toContain('1.0.0, 2.0.0');
    expect(asked).not.toContain(releaseUrl('test-tool', '3.0.0'));
    expect((await failure(loader.release('other', '1.0.0'))).code).toBe('bad-release');
    expect((await failure(loader.versions('offline'))).code).toBe('network');
    expect((await failure(loader.versions('busy'))).code).toBe('network');
    expect((await failure(loader.versions('../evil'))).code).toBe('invalid-pin');
    expect((await failure(loader.release('test-tool', '1.0'))).code).toBe('invalid-pin');
  });

  it('forgets a failed request, so trying again fetches again', async () => {
    const answers: Record<string, Answer> = {
      [registry('test-tool')]: offline(),
      [listing('test-tool')]: offline(),
    };
    const { fetch, asked } = fakeFetch(answers);
    const loader = createPackLoader({ fetch });
    await failure(loader.versions('test-tool'));
    answers[registry('test-tool')] = meta(['1.0.0']);
    expect((await loader.versions('test-tool')).versions).toEqual(['1.0.0']);
    expect(asked.length).toBe(3);
  });

  it("asks jsDelivr's listing when the registry can't answer", async () => {
    // A browser sees the registry's 404 for a missing package as a failed request (no CORS).
    const { fetch } = fakeFetch({
      [registry('test-tool')]: offline(),
      [listing('test-tool')]: {
        tags: { latest: '2.0.0' },
        versions: [{ version: '2.0.0' }, { version: '1.0.0' }, { version: '0.0.0-stage' }],
      },
      [registry('missing')]: offline(),
    });
    const loader = createPackLoader({ fetch });
    expect(await loader.versions('test-tool')).toEqual({
      id: 'test-tool',
      versions: ['1.0.0', '2.0.0'],
      latest: '2.0.0',
    });
    expect((await failure(loader.versions('missing'))).code).toBe('unknown-pack');
  });

  it('adds a dependency the pins leave out, at the highest version its range allows', async () => {
    const addon = {
      ...v1,
      manifest: { ...manifest('1.0.0'), id: 'test-addon', dependencies: { 'test-tool': '^1.0.0' } },
    };
    const { fetch } = fakeFetch({
      ...files(),
      [registry('test-tool')]: meta(['1.0.0', '1.2.0', '2.0.0']),
      [releaseUrl('test-tool', '1.2.0')]: { ...v1, manifest: manifest('1.2.0') },
      [registry('test-addon')]: meta(['1.0.0']),
      [releaseUrl('test-addon', '1.0.0')]: addon,
    });
    const loader = createPackLoader({ fetch });
    const releases = await loader.resolve([{ id: 'test-addon', version: '1.0.0' }]);
    expect(releases.map((r) => `${r.manifest.id}@${r.manifest.version}`)).toEqual([
      'test-tool@1.2.0',
      'test-addon@1.0.0',
    ]);
  });
});

describe('upgrade flow', () => {
  it('reads what a character file pins', () => {
    const read = readCharacter(JSON.stringify(character));
    expect(read.ok && read.pins).toEqual([{ id: 'test-tool', version: '1.0.0' }]);
    expect(readCharacter('{').ok).toBe(false);
    expect(readCharacter('[]').ok).toBe(false);
    expect(readCharacter('{"specVersion":"0.1.0","packs":[]}').ok).toBe(false);
  });

  it('offers the pinned version and every later one, latest by default', async () => {
    const { fetch } = fakeFetch(files());
    const { choices, errors } = await targetChoices(createPackLoader({ fetch }), [
      { id: 'test-tool', version: '1.0.0' },
    ]);
    expect(errors).toEqual([]);
    expect(choices).toEqual([
      { id: 'test-tool', pinned: '1.0.0', versions: ['2.0.0', '1.0.0'], latest: '2.0.0' },
    ]);
  });

  it('reports an unknown pack and an unpublished pin', async () => {
    const { fetch } = fakeFetch(files());
    const { errors } = await targetChoices(createPackLoader({ fetch }), [
      { id: 'missing', version: '1.0.0' },
      { id: 'test-tool', version: '1.5.0' },
    ]);
    expect(errors.map((e) => e.code)).toEqual(['unknown-pack', 'version-not-published']);
  });

  it('upgrades with the two releases it needs and words the report', async () => {
    const { fetch, asked } = fakeFetch(files());
    const loader = createPackLoader({ fetch });
    const outcome = await runUpgrade({
      loader,
      character: character as unknown as CharacterFile,
      targets: { 'test-tool': '2.0.0' },
      specText,
    });
    if (!outcome.ok) throw new Error(outcome.errors.join('\n'));
    expect(new Set(asked)).toEqual(
      new Set([
        registry('test-tool'),
        releaseUrl('test-tool', '1.0.0'),
        releaseUrl('test-tool', '2.0.0'),
        textUrl('test-tool', '1.0.0'),
        textUrl('test-tool', '2.0.0'),
      ]),
    );
    expect(asked.length).toBe(5);
    expect(outcome.character.packs).toEqual([{ id: 'test-tool', version: '2.0.0' }]);
    expect(outcome.character.inventory?.[0]?.item).toBe('test-tool:gear.cord');
    const { report } = outcome;
    expect(report.packs).toEqual([
      { id: 'test-tool', name: 'Test Tool', from: '1.0.0', to: '2.0.0' },
    ]);
    expect(report.steps.map((s) => s.text)).toEqual([
      '"Rope" is now "Cord".',
      '"Might" is now "Strength".',
    ]);
    expect(report.values).toContainEqual({
      field: 'test-tool:stats.carry',
      name: 'Carrying capacity',
      shown: true,
      after: '20',
    });
    expect(report.spec).toEqual({ from: '0.1.0', to: engine.SPEC_VERSION, steps: [] });
    expect(report.pending).toEqual(['Choose a motto']);
    expect(report.errors).toEqual([]);
  });

  it('refuses a target below the pin, and a file from a newer spec', async () => {
    const { fetch } = fakeFetch({
      ...files(),
      [registry('test-tool')]: meta(['0.9.0', '1.0.0']),
      [releaseUrl('test-tool', '0.9.0')]: { ...v1, manifest: manifest('0.9.0') },
    });
    const loader = createPackLoader({ fetch });
    const back = await runUpgrade({
      loader,
      character: character as unknown as CharacterFile,
      targets: { 'test-tool': '0.9.0' },
      specText,
    });
    expect(back).toEqual({
      ok: false,
      errors: ['This character cannot be moved to an older version of test-tool.'],
    });
    const future = await runUpgrade({
      loader,
      character: { ...character, specVersion: '99.0.0' } as unknown as CharacterFile,
      targets: {},
      specText,
    });
    expect(future.ok).toBe(false);
    expect(!future.ok && future.errors[0]).toContain('newer than this app supports');
  });

  it('says when the network fails', async () => {
    const { fetch } = fakeFetch({
      [registry('test-tool')]: meta(['1.0.0', '2.0.0']),
      [releaseUrl('test-tool', '1.0.0')]: offline(),
    });
    const outcome = await runUpgrade({
      loader: createPackLoader({ fetch }),
      character: character as unknown as CharacterFile,
      targets: { 'test-tool': '2.0.0' },
      specText,
    });
    expect(outcome.ok).toBe(false);
    expect(!outcome.ok && outcome.errors[0]).toContain("Couldn't reach cdn.jsdelivr.net");
  });
});

// The tool's example, a 5E warlock saved with 5e-srd-5.1 0.1.0, through the published chain to
// 0.4.0: the releases are built from their git tags, so the test skips in a clone without them.
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const tags = ['0.1.0', '0.4.0'].map((v) => `@opencharacter/5e-srd-5.1@${v}`);
const tagged = tags.every((t) => git('tag', '--list', t).trim() !== '');

describe('the tool example', { timeout: 120_000 }, () => {
  it.skipIf(!tagged)('upgrades through every script from 0.1.0 to 0.4.0', async () => {
    const dir = join(root, 'packs/5e/srd-5.1');
    const [old, next] = tags.map((t) => releaseAt(root, t, dir)) as [PackRelease, PackRelease];
    const { fetch, asked } = fakeFetch({
      [registry('5e-srd-5.1')]: meta(['0.1.0', '0.2.0', '0.3.0', '0.4.0']),
      [releaseUrl('5e-srd-5.1', '0.1.0')]: old,
      [releaseUrl('5e-srd-5.1', '0.4.0')]: next,
    });
    const example = readFileSync(
      join(root, 'apps/website/src/tools/example-character.json'),
      'utf8',
    );
    const read = readCharacter(example);
    if (!read.ok) throw new Error(read.message);
    const outcome = await runUpgrade({
      loader: createPackLoader({ fetch }),
      character: read.character,
      targets: { '5e-srd-5.1': '0.4.0' },
      specText,
    });
    if (!outcome.ok) throw new Error(outcome.errors.join('\n'));
    // Only the pinned release and the target: the target carries every script.
    expect(asked.filter((u) => u.endsWith('release.json'))).toEqual([
      releaseUrl('5e-srd-5.1', '0.1.0'),
      releaseUrl('5e-srd-5.1', '0.4.0'),
    ]);
    const scripts = new Set(outcome.report.steps.map((s) => `${s.from} → ${s.to}`));
    expect([...scripts]).toEqual(['0.1.0 → 0.2.0', '0.3.0 → 0.4.0']);
    expect(outcome.report.steps[1]?.text).toBe(
      // No text was fetched here, so the names are IDs.
      'Saved state "hellishRebukeUsed" on 5e-srd-5.1:race moved to "5e-srd-5.1:traits.infernal-legacy".',
    );
    expect(outcome.report.errors).toEqual([]);
    expect(outcome.report.pending.length).toBeGreaterThan(0);
  });
});

// The guide's snippet, run as written against the engine's source, its fetch answered here.
describe('upgrading in the browser guide', { timeout: 30_000 }, () => {
  it('runs its code as written', async () => {
    const page = readFileSync(
      join(root, 'apps/website/guides/upgrading-in-the-browser.md'),
      'utf8',
    );
    const block = [...page.matchAll(/```ts\n([\s\S]*?)```/g)]
      .map((m) => m[1] as string)
      .find((code) => code.includes('upgradeCharacter'));
    if (!block) throw new Error('the guide has no upgradeCharacter block');
    expect(block).toMatch(/from 'https:\/\/esm\.sh\/@opencharacter\/engine@[\d.]+\?bundle'/);
    const dir = mkdtempSync(join(tmpdir(), 'ocf-tool-guide-'));
    let js: string;
    try {
      writeFileSync(join(dir, 'snippet.ts'), `${block}\nexport {};\n`);
      const tsc = join(root, 'node_modules/typescript/bin/tsc');
      // Types removed only: tsc reports the URL import it can't resolve, and writes the file.
      try {
        execFileSync(
          process.execPath,
          [
            tsc,
            '--noCheck',
            '--noResolve',
            '--target',
            'ES2022',
            '--module',
            'ESNext',
            'snippet.ts',
          ],
          { cwd: dir },
        );
      } catch {}
      js = readFileSync(join(dir, 'snippet.js'), 'utf8')
        .replace(/^import [^;]*;$/gm, '')
        .replace(/^export \{\};$/m, '');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const { fetch } = fakeFetch(files());
    const logs: unknown[][] = [];
    const run = new Function(
      'loadRuleset',
      'upgrade',
      'fetch',
      'character',
      'console',
      `return (async () => { ${js.replaceAll("'5e-srd-5.1': '0.4.1'", "'test-tool': '2.0.0'")} })();`,
    ) as (...args: unknown[]) => Promise<void>;
    await run(engine.loadRuleset, engine.upgrade, fetch, character, {
      log: (...args: unknown[]) => logs.push(args),
    });
    expect(logs).toEqual([[2, 'steps', 1, 'pending']]);
  });
});
