import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import semver from 'semver';
import { parse } from 'yaml';
import {
  buildRelease,
  checkRelease,
  type PackRelease,
  type ReleaseDependencies,
} from '../../packages/engine/src/index.ts';
import type { BuiltPack } from '../build/index.ts';
import { loadPack, SchemaValidator, visibleFamilies, YamlCache } from '../validate/load.ts';
import { Reporter } from '../validate/report.ts';
import { specNeed, type SpecRelease } from './spec-minimum.ts';

// Release checks: packages/spec/docs/versioning.md, "The release flow".

export interface PublishedReleases {
  /** The release published under the pack's current version, if any. */
  same?: PackRelease;
  /** The latest release published under a lower version, if any. */
  previous?: PackRelease;
}

export interface ReleaseFinding {
  pack: string;
  level: 'error' | 'warn' | 'info';
  code: string;
  message: string;
}

/** The release fields a version pins (formulas are derived from them). */
const pinned = (r: PackRelease) =>
  JSON.stringify({
    manifest: r.manifest,
    rules: r.rules,
    content: r.content,
    upgrades: r.upgrades ?? [],
  });

/**
 * The highest published release of a pack whose version satisfies a range (for a previous
 * release's dependencies).
 */
export type PublishedInRange = (pack: BuiltPack, range: string) => PackRelease | undefined;

/**
 * A release's dependencies, transitively, in load order: the pack as built when
 * its version satisfies the range, else the highest published release that does. One that can't
 * be found is left out, and checkRelease reports it as `missing-dependency`.
 */
function dependenciesOf(
  release: PackRelease,
  built: BuiltPack[],
  inRange: PublishedInRange,
): PackRelease[] {
  const out = new Map<string, PackRelease>();
  const visit = (r: PackRelease) => {
    for (const [id, range] of Object.entries(r.manifest.dependencies ?? {})) {
      if (out.has(id)) continue;
      const pack = built.find((p) => p.id === id);
      if (!pack) continue;
      const found = semver.satisfies(pack.release.manifest.version, range)
        ? pack.release
        : inRange(pack, range);
      if (!found) continue;
      out.set(id, found);
      visit(found);
    }
  };
  visit(release);
  return [...out.values()].toReversed();
}

/** The published spec releases and the spec version in this tree (`SPEC_VERSION`). */
export interface SpecVersions {
  releases: SpecRelease[];
  version: string;
}

/**
 * Checks each pack against its published releases. A pack with a pending changeset (`pending`:
 * pack ID → the version `pnpm version-packages` will give it) is checked as that version, so a
 * change to a published version passes once a changeset bumps it. With `spec`, each pack's
 * `specVersion` must be a spec its release is valid under; one that needs the pending spec
 * version is raised by the version step, so it only needs a pending bump.
 */
export function releaseCheck(
  current: BuiltPack[],
  published: (pack: BuiltPack) => PublishedReleases,
  inRange: PublishedInRange = () => undefined,
  pending: ReadonlyMap<string, string> = new Map(),
  spec?: SpecVersions,
): ReleaseFinding[] {
  const findings: ReleaseFinding[] = [];
  if (spec) {
    const next = pending.get('spec') ?? spec.version;
    for (const pack of current) {
      const need = specNeed(pack, spec.releases, next);
      if (!need) continue;
      const declared = pack.release.manifest.specVersion;
      const uses = need.problems.slice(0, 3).join('; ');
      if (semver.gt(need.version, spec.version) && pending.has(pack.id)) {
        findings.push({
          pack: pack.id,
          level: 'info',
          code: 'spec-version-pending',
          message: `${pack.id}: needs spec ${need.version} (${uses}); pnpm version-packages sets its specVersion.`,
        });
      } else {
        findings.push({
          pack: pack.id,
          level: 'error',
          code: 'spec-version-too-low',
          message: semver.gt(need.version, spec.version)
            ? `${pack.id} declares specVersion ${declared} but needs spec ${need.version} (${uses}). Add a changeset for it (pnpm changeset); pnpm version-packages sets its specVersion.`
            : `${pack.id} declares specVersion ${declared} but needs spec ${need.version} (${uses}). Set specVersion: ${need.version} in its pack.yaml.`,
        });
      }
    }
  }
  const built = current.map((pack) => {
    const from = pack.release.manifest.version;
    const to = pending.get(pack.id);
    if (!to || to === from) return pack;
    findings.push({
      pack: pack.id,
      level: 'info',
      code: 'pending-bump',
      message: `${pack.id} ${from} → ${to} (pending changeset)`,
    });
    const manifest = { ...pack.release.manifest, version: to };
    return { ...pack, release: { ...pack.release, manifest } };
  });
  for (const pack of built) {
    const { same, previous } = published(pack);
    const version = pack.release.manifest.version;
    if (same) {
      if (pinned(same) !== pinned(pack.release)) {
        findings.push({
          pack: pack.id,
          level: 'error',
          code: 'published-version-changed',
          message: `${pack.id} ${version} is already published, and the pack has changed since. Bump its version (pnpm changeset).`,
        });
      }
      continue;
    }
    if (!previous) {
      findings.push({
        pack: pack.id,
        level: 'info',
        code: 'first-release',
        message: `${pack.id} ${version}: no earlier release; nothing to compare.`,
      });
      continue;
    }
    const dependencies: ReleaseDependencies = {
      previous: dependenciesOf(previous, built, inRange),
      next: dependenciesOf(pack.release, built, inRange),
    };
    const result = checkRelease(previous, pack.release, dependencies);
    // The published release no longer type-checks under this engine: it was checked when
    // published, so apps load it with the build's checks skipped, or take the fixed release.
    for (const warning of result.warnings) {
      findings.push({
        pack: pack.id,
        level: 'warn',
        code: warning.code,
        message: `${pack.id} ${previous.manifest.version} (published) under this engine: ${warning.code} ${JSON.stringify(warning.data ?? {})}`,
      });
    }
    for (const error of result.errors) {
      findings.push({
        pack: pack.id,
        level: 'error',
        code: error.code,
        message: `${pack.id} ${previous.manifest.version} → ${version}: ${error.code} ${JSON.stringify(error.data ?? {})}`,
      });
    }
    if (result.ok) {
      findings.push({
        pack: pack.id,
        level: 'info',
        code: 'ok',
        message: `${pack.id} ${previous.manifest.version} → ${version}: ${result.changes.length} shape or interface change(s), covered.`,
      });
    }
  }
  return findings;
}

/** Published releases from git tags (`<package name>@<version>`, as Changesets tags them). */
export function publishedFromGit(root: string): (pack: BuiltPack) => PublishedReleases {
  return (pack) => {
    const name = `@opencharacter/${pack.id}`;
    const tags = execFileSync('git', ['tag', '--list', `${name}@*`], {
      cwd: root,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean)
      .map((tag) => ({ tag, version: tag.slice(name.length + 1) }))
      .filter((t) => semver.valid(t.version));
    const version = pack.release.manifest.version;
    const same = tags.find((t) => t.version === version);
    const lower = tags
      .filter((t) => semver.lt(t.version, version))
      .toSorted((a, b) => semver.rcompare(a.version, b.version))[0];
    return {
      ...(same ? { same: releaseAt(root, same.tag, pack.dir) } : {}),
      ...(lower ? { previous: releaseAt(root, lower.tag, pack.dir) } : {}),
    };
  };
}

/** The highest published release (git tag) of a pack whose version satisfies a range. */
export function publishedInRangeFromGit(root: string): PublishedInRange {
  return (pack, range) => {
    const name = `@opencharacter/${pack.id}`;
    const best = execFileSync('git', ['tag', '--list', `${name}@*`], {
      cwd: root,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean)
      .map((tag) => ({ tag, version: tag.slice(name.length + 1) }))
      .filter((t) => semver.valid(t.version) && semver.satisfies(t.version, range))
      .toSorted((a, b) => semver.rcompare(a.version, b.version))[0];
    return best ? releaseAt(root, best.tag, pack.dir) : undefined;
  };
}

/**
 * The release published under a git tag, built from the pack's source at that tag. The pack's
 * dependencies come out of the same tag, since its rules expand their families.
 */
export function releaseAt(root: string, tag: string, packDir: string): PackRelease {
  const tmp = mkdtempSync(join(tmpdir(), 'ocf-release-'));
  try {
    const rel = relative(root, packDir);
    const dirs = packDirsAt(root, tag, rel);
    const archive = execFileSync('git', ['archive', '--format=tar', tag, ...dirs], {
      cwd: root,
      maxBuffer: 1 << 30,
    });
    execFileSync('tar', ['-x', '-C', tmp], { input: archive });
    return releaseFromSource(tmp, join(tmp, rel));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** A pack's folder and its dependencies' (transitively) at a git tag, relative to the repo. */
function packDirsAt(root: string, tag: string, rel: string): string[] {
  const packsRel = dirname(dirname(rel));
  const byId = new Map<string, string>();
  for (const file of execFileSync('git', ['ls-tree', '-r', '--name-only', tag, '--', packsRel], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 30,
  }).split('\n')) {
    const dir = dirname(file);
    // A pack lives at <packs>/<game>/<pack>/ and its ID is <game>-<pack>.
    if (basename(file) === 'pack.yaml' && dirname(dirname(dir)) === packsRel)
      byId.set(`${basename(dirname(dir))}-${basename(dir)}`, dir);
  }
  const dirs: string[] = [];
  const visit = (dir: string) => {
    if (dirs.includes(dir)) return;
    dirs.push(dir);
    const manifest = parse(
      execFileSync('git', ['show', `${tag}:${dir}/pack.yaml`], { cwd: root, encoding: 'utf8' }),
    ) as { dependencies?: Record<string, string> } | null;
    for (const dep of Object.keys(manifest?.dependencies ?? {})) {
      const depDir = byId.get(dep);
      if (depDir) visit(depDir);
    }
  };
  visit(rel);
  return dirs;
}

/**
 * A pack's release, built from its source in `packDir` (`root`: the repo holding it), as
 * `pnpm build:packs` builds it: its rules expand the families of the packs beside it that it
 * depends on. Throws on a problem rather than leave a document out.
 */
export function releaseFromSource(root: string, packDir: string): PackRelease {
  const packsDir = dirname(dirname(packDir));
  const packDirs = readdirSync(packsDir, { withFileTypes: true })
    .filter((game) => game.isDirectory())
    .flatMap((game) =>
      readdirSync(join(packsDir, game.name), { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => join(packsDir, game.name, e.name)),
    )
    .filter((dir) => existsSync(join(dir, 'pack.yaml')));
  const cache = new YamlCache();
  const reporter = new Reporter();
  const pack = loadPack(
    packDir,
    root,
    new SchemaValidator(),
    reporter,
    cache,
    visibleFamilies(packDirs, cache),
  );
  if (!pack || reporter.errors.length > 0)
    throw new Error(
      `could not build ${relative(root, packDir)}: ${reporter.errors
        .map((e) => `${e.file}: ${e.message}`)
        .join('; ')}`,
    );
  return buildRelease({
    manifest: pack.manifest,
    rules: pack.rules.map((r) => r.doc),
    content: pack.content.map((c) => c.doc),
    upgrades: pack.upgrades.map((u) => u.doc),
  });
}

export interface PackBump {
  id: string;
  from: string;
  to: string;
}

/**
 * After `changeset version` bumps package.json versions, copies each pack's package.json version
 * into its pack.yaml (pack.yaml's version is what characters pin). Returns the packs changed.
 */
export function syncPackVersions(packsDir: string): PackBump[] {
  const bumps: PackBump[] = [];
  for (const game of readdirSync(packsDir, { withFileTypes: true }).filter((e) =>
    e.isDirectory(),
  )) {
    for (const entry of readdirSync(join(packsDir, game.name), { withFileTypes: true }).filter(
      (e) => e.isDirectory(),
    )) {
      const dir = join(packsDir, game.name, entry.name);
      const manifest = join(dir, 'pack.yaml');
      const pkg = join(dir, 'package.json');
      if (!existsSync(manifest) || !existsSync(pkg)) continue;
      const to = (JSON.parse(readFileSync(pkg, 'utf8')) as { version: string }).version;
      const text = readFileSync(manifest, 'utf8');
      const id = /^id: *(\S+)/m.exec(text)?.[1];
      const from = /^version: *(\S+)/m.exec(text)?.[1];
      if (!id || !from || from === to) continue;
      writeFileSync(manifest, text.replace(/^version: .*$/m, `version: ${to}`));
      bumps.push({ id, from, to });
    }
  }
  return bumps;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Only pins of the old version move, so an upgrade test's pin of another version stays. */
export function syncPinnedVersions(root: string, files: string[], bumps: PackBump[]): string[] {
  const patterns = bumps.flatMap(({ id, from, to }) => {
    const q = `['"]?`;
    return [
      {
        re: new RegExp(
          `(${q}id${q}: *${q}${escape(id)}${q}, *${q}version${q}: *${q})${escape(from)}(?![\\w.-])`,
          'g',
        ),
        to,
      },
      {
        re: new RegExp(
          `(^([ \\t]*)- id: *${q}${escape(id)}${q}[ \\t]*\\r?\\n\\2  version: *${q})${escape(from)}(?![\\w.-])`,
          'gm',
        ),
        to,
      },
    ];
  });
  const changed: string[] = [];
  for (const file of files) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8');
    let next = text;
    for (const { re, to } of patterns) next = next.replace(re, `$1${to}`);
    if (next !== text) {
      writeFileSync(path, next);
      changed.push(file);
    }
  }
  return changed;
}

/**
 * A dependency range (`<pack ID>: <range>`, in YAML, JSON or code) on a bumped pack that the old
 * version satisfied and the new one doesn't becomes the new version's caret range. Others stay.
 */
export function bumpDependencyRanges(text: string, bumps: PackBump[]): string {
  let next = text;
  for (const { id, from, to } of bumps) {
    const re = new RegExp(
      `(?<![\\w.:/@-])(['"]?)${escape(id)}\\1(: *)(?:(['"])([^'"\\n]+)\\3|([^\\s,}'"#]+))`,
      'g',
    );
    next = next.replace(
      re,
      (match, q: string, colon: string, rq?: string, quoted?: string, bare?: string) => {
        const range = (quoted ?? bare ?? '').trim();
        if (!semver.validRange(range)) return match;
        if (!semver.satisfies(from, range) || semver.satisfies(to, range)) return match;
        return `${q}${id}${q}${colon}${rq ?? ''}^${to}${rq ?? ''}`;
      },
    );
  }
  return next;
}

/** Applies bumpDependencyRanges to each file. Returns the files changed. */
export function syncDependencyRanges(root: string, files: string[], bumps: PackBump[]): string[] {
  const changed: string[] = [];
  for (const file of files) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8');
    const next = bumpDependencyRanges(text, bumps);
    if (next !== text) {
      writeFileSync(path, next);
      changed.push(file);
    }
  }
  return changed;
}

/**
 * An official pack's own dependency ranges (`pack.yaml`) that a bump leaves. A pack this version
 * step also bumps releases with the new range, so its range moves; any other pack's needs its own
 * changeset, so it is only reported. Returns both lists of files.
 */
export function syncPackRanges(
  root: string,
  manifests: string[],
  bumps: PackBump[],
): { moved: string[]; stale: string[] } {
  const released = new Set(bumps.map((b) => b.id));
  const moved: string[] = [];
  const stale: string[] = [];
  for (const file of manifests) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8');
    const next = bumpDependencyRanges(text, bumps);
    if (next === text) continue;
    const id = /^id: *(\S+)/m.exec(text)?.[1];
    if (id && released.has(id)) {
      writeFileSync(path, next);
      moved.push(file);
    } else stale.push(file);
  }
  return { moved, stale };
}

export interface SpecBump {
  from: string;
  to: string;
}

const SPEC_SOURCE = 'packages/spec/src/index.ts';
const majorMinor = (v: string) => v.split('.').slice(0, 2).join('.');

/**
 * After `changeset version` bumps `@opencharacter/spec`, moves the spec version everywhere it is
 * stated: `SPEC_VERSION` (which `SCHEMA_BASE` derives from), the `schemas/<major.minor>/` path of
 * every schema ID and link, the prose and badge that name the current version, and the `specVersion`
 * of the example characters, the docs' samples and the test cases' expected output (they follow
 * the current spec). Other minimums and records stay. Returns the bump, the files changed and the
 * spec upgrades the bump crosses (`data/spec-upgrades.json`: those files are re-stamped, not
 * migrated), or undefined when they match.
 */
export function syncSpecVersion(
  root: string,
  files: string[],
): { bump: SpecBump; files: string[]; upgrades: string[] } | undefined {
  const pkg = join(root, 'packages', 'spec', 'package.json');
  const to = (JSON.parse(readFileSync(pkg, 'utf8')) as { version: string }).version;
  const source = readFileSync(join(root, SPEC_SOURCE), 'utf8');
  const from = /SPEC_VERSION = '([^']+)'/.exec(source)?.[1];
  if (!from) throw new Error(`no SPEC_VERSION in ${SPEC_SOURCE}`);
  if (from === to) return undefined;
  const patterns: [RegExp, string][] = [
    [new RegExp(`(SPEC_VERSION = ')${escape(from)}'`, 'g'), `$1${to}'`],
    [
      new RegExp(
        `(Spec (?:version )?\\**|current version is \\**)${escape(from)}(?![\\w-]|\\.\\d)`,
        'g',
      ),
      `$1${to}`,
    ],
    [new RegExp(`(shields\\.io/badge/spec-)${escape(from)}(?=-)`, 'g'), `$1${to}`],
  ];
  // Example characters, the docs' samples and test cases' expected output are not records: they
  // follow the current spec.
  const examples: [RegExp, string] = [
    new RegExp(`^( *(?:- )?specVersion: ['"]?)${escape(from)}(['"]?)$`, 'gm'),
    `$1${to}$2`,
  ];
  const samples: [RegExp, string] = [
    new RegExp(`(['"]?specVersion['"]?: *['"]?)${escape(from)}(?![\\w-]|\\.\\d)`, 'g'),
    `$1${to}`,
  ];
  if (majorMinor(from) !== majorMinor(to)) {
    patterns.push([
      new RegExp(`(?<![\\w.-])schemas/${escape(majorMinor(from))}/`, 'g'),
      `schemas/${majorMinor(to)}/`,
    ]);
  }
  const changed: string[] = [];
  for (const file of new Set([SPEC_SOURCE, ...files])) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8');
    let next = text;
    for (const [re, sub] of patterns) next = next.replace(re, sub);
    if (
      file.startsWith('examples/') ||
      /^packages\/spec\/tests\/cases\/.*\/expected\.yaml$/.test(file)
    )
      next = next.replace(examples[0], examples[1]);
    if (/\.mdx?$/.test(file)) next = next.replace(samples[0], samples[1]);
    if (next !== text) {
      writeFileSync(path, next);
      changed.push(file);
    }
  }
  const data = join(root, 'packages', 'spec', 'data', 'spec-upgrades.json');
  const upgrades = existsSync(data)
    ? (JSON.parse(readFileSync(data, 'utf8')) as { items: { id: string }[] }).items
        .map((u) => u.id)
        .filter((id) => semver.gt(id, from) && semver.lte(id, to))
    : [];
  return { bump: { from, to }, files: changed, upgrades };
}

export function pinFiles(root: string): string[] {
  return execFileSync(
    'git',
    [
      'ls-files',
      '--',
      ':!packs/*/*/content',
      ':!packs/*/*/rules',
      ':!packs/*/*/i18n',
      ':!packs/*/*/upgrades',
    ],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
    .split('\n')
    .filter(
      (f) =>
        /\.(ya?ml|md|mdx|tsx?|jsx?|mjs|json|html|astro)$/.test(f) &&
        !/(^|\/)CHANGELOG\.md$/.test(f) &&
        !/^packs\/[^/]+\/[^/]+\/(pack\.yaml|package\.json)$/.test(f) &&
        !/(^|\/)(node_modules|dist)\//.test(f),
    );
}
