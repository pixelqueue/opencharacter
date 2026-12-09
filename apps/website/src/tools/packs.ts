import type { PackRelease } from '@opencharacter/engine';
import semver from 'semver';

// Loads published `@opencharacter/*` packs in the browser, for the website's tools. A pack's npm
// package carries its whole release as one JSON file (`dist/release.json`) and its default
// language's text beside it (`dist/i18n/<language>.json`). These are plain files, so they come
// from jsDelivr's npm mirror as published, with no build step, cross-origin and cached as
// immutable. The list of a pack's versions comes from the npm registry itself.
//
// Only what is asked for is fetched: one registry request per pack (jsDelivr's listing when the
// registry can't answer), one file per release or text.
// Every request is kept for the session, so the same file is never fetched twice.

export const CDN = 'https://cdn.jsdelivr.net/npm';
export const REGISTRY = 'https://registry.npmjs.org';
/** jsDelivr's listing of a package's versions: the fallback when the registry can't answer. */
export const LISTING = 'https://data.jsdelivr.com/v1/packages/npm';
export const SCOPE = '@opencharacter';

export type PackLoadErrorCode =
  /** Not a pack ID or version this loader will put into a URL. */
  | 'invalid-pin'
  /** npm has no such package. */
  | 'unknown-pack'
  /** npm has the package, but not this version. */
  | 'version-not-published'
  /** The request failed, or the CDN or registry answered with an error. */
  | 'network'
  /** The file isn't a pack release or its text. */
  | 'bad-release';

export class PackLoadError extends Error {
  readonly code: PackLoadErrorCode;
  readonly pack: string;
  readonly version: string | undefined;
  constructor(code: PackLoadErrorCode, pack: string, version: string | undefined, message: string) {
    super(message);
    this.name = 'PackLoadError';
    this.code = code;
    this.pack = pack;
    this.version = version;
  }
}

export interface PackVersions {
  id: string;
  /** Every published version except prereleases (the `0.0.0-stage` placeholders), ascending. */
  versions: string[];
  /** The `latest` dist-tag, else the highest version. */
  latest: string;
}

export interface Pin {
  id: string;
  version: string;
}

/** One request, as it starts and as it ends: for a progress list. */
export interface FetchEvent {
  kind: 'versions' | 'release' | 'text';
  pack: string;
  version?: string;
  state: 'start' | 'done' | 'error';
}

export interface PackLoaderOptions {
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  cdn?: string;
  registry?: string;
  listing?: string;
  onFetch?: (event: FetchEvent) => void;
}

export interface PackLoader {
  /** The pack's published versions (one registry request per pack). */
  versions(id: string): Promise<PackVersions>;
  /** A published release, checked to be the one asked for. */
  release(id: string, version: string): Promise<PackRelease>;
  /** A release's text in `language`; `{}` when the package has none. */
  text(id: string, version: string, language: string): Promise<Record<string, string>>;
  /**
   * The releases a ruleset needs for these pins: each pinned release, after any dependency it
   * declares that the pins don't name (the highest published version its range allows). Pinned
   * releases are fetched in parallel.
   */
  resolve(pins: readonly Pin[]): Promise<PackRelease[]>;
}

const PACK_ID = /^[a-z0-9][a-z0-9.-]*$/;

/** The npm package of a pack: `@opencharacter/<id>`. */
export const packageName = (id: string) => `${SCOPE}/${id}`;

/** A file in a published pack package, on the CDN. */
export const fileUrl = (id: string, version: string, file: string, cdn = CDN) =>
  `${cdn}/${packageName(id)}@${version}/${file}`;

function checkPin(id: string, version?: string): void {
  if (!PACK_ID.test(id))
    throw new PackLoadError('invalid-pin', id, version, `"${id}" is not a pack ID.`);
  if (version !== undefined && semver.valid(version) !== version)
    throw new PackLoadError('invalid-pin', id, version, `"${version}" is not a version.`);
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const unknownPack = (id: string) =>
  new PackLoadError(
    'unknown-pack',
    id,
    undefined,
    `There is no published pack "${id}" (no ${packageName(id)} on npm).`,
  );

/** The released versions and `latest`, from the registry's or jsDelivr's metadata. */
function readVersions(id: string, list: string[], tagged: unknown): PackVersions {
  const released = list
    .filter((v) => semver.valid(v) && semver.prerelease(v) === null)
    .toSorted(semver.compare);
  if (released.length === 0)
    throw new PackLoadError(
      'unknown-pack',
      id,
      undefined,
      `${packageName(id)} has no released version yet.`,
    );
  const latest =
    typeof tagged === 'string' && released.includes(tagged) ? tagged : (released.at(-1) as string);
  return { id, versions: released, latest };
}

export function createPackLoader(options: PackLoaderOptions = {}): PackLoader {
  const get = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const cdn = options.cdn ?? CDN;
  const registry = options.registry ?? REGISTRY;
  const listing = options.listing ?? LISTING;
  const emit = options.onFetch ?? (() => {});
  const cache = new Map<string, Promise<unknown>>();

  /** Kept per key; a failed request is forgotten, so a retry fetches again. */
  function once<T>(key: string, make: () => Promise<T>): Promise<T> {
    let found = cache.get(key) as Promise<T> | undefined;
    if (!found) {
      found = make();
      cache.set(key, found);
      found.catch(() => cache.delete(key));
    }
    return found;
  }

  async function request(
    event: Omit<FetchEvent, 'state'>,
    url: string,
    init: RequestInit | undefined,
    missing: () => PackLoadError | null,
  ): Promise<unknown> {
    emit({ ...event, state: 'start' });
    try {
      let response: Response;
      try {
        response = await get(url, init);
      } catch (error) {
        throw new PackLoadError(
          'network',
          event.pack,
          event.version,
          `Couldn't reach ${new URL(url).host}: check your connection and try again. (${String(error)})`,
        );
      }
      if (response.status === 404) {
        const error = missing();
        if (error) throw error;
        emit({ ...event, state: 'done' });
        return null;
      }
      if (!response.ok)
        throw new PackLoadError(
          'network',
          event.pack,
          event.version,
          `${new URL(url).host} answered ${response.status} for ${url}. Try again later.`,
        );
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        throw new PackLoadError(
          'bad-release',
          event.pack,
          event.version,
          `${url} isn't valid JSON.`,
        );
      }
      emit({ ...event, state: 'done' });
      return data;
    } catch (error) {
      emit({ ...event, state: 'error' });
      throw error;
    }
  }

  /**
   * The registry answers a missing package without CORS headers, so a browser sees only a failed
   * request. jsDelivr's listing tells a missing package from a network failure, and stands in
   * while the registry is down.
   */
  async function fromListing(id: string, failure: PackLoadError): Promise<PackVersions> {
    const data = await request(
      { kind: 'versions', pack: id },
      `${listing}/${packageName(id)}`,
      undefined,
      () => unknownPack(id),
    ).catch((error: unknown) => {
      throw error instanceof PackLoadError && error.code === 'unknown-pack' ? error : failure;
    });
    if (!isRecord(data) || !Array.isArray(data.versions)) throw failure;
    const list = data.versions.flatMap((v: unknown) =>
      isRecord(v) && typeof v.version === 'string' ? [v.version] : [],
    );
    return readVersions(id, list, isRecord(data.tags) ? data.tags.latest : undefined);
  }

  const versions = (id: string): Promise<PackVersions> =>
    once(`versions:${id}`, async () => {
      checkPin(id);
      let data: unknown;
      try {
        data = await request(
          { kind: 'versions', pack: id },
          `${registry}/${encodeURIComponent(packageName(id))}`,
          // The abbreviated metadata: versions and dist-tags only.
          { headers: { accept: 'application/vnd.npm.install-v1+json' } },
          () => unknownPack(id),
        );
      } catch (error) {
        if (error instanceof PackLoadError && error.code === 'network')
          return fromListing(id, error);
        throw error;
      }
      if (!isRecord(data) || !isRecord(data.versions))
        throw new PackLoadError('network', id, undefined, `npm's answer for ${id} isn't readable.`);
      const tags = isRecord(data['dist-tags']) ? data['dist-tags'] : {};
      return readVersions(id, Object.keys(data.versions), tags.latest);
    });

  async function published(id: string, version: string): Promise<void> {
    checkPin(id, version);
    const known = await versions(id);
    if (!known.versions.includes(version))
      throw new PackLoadError(
        'version-not-published',
        id,
        version,
        `${id} ${version} isn't published. Published versions: ${known.versions.join(', ')}.`,
      );
  }

  const release = (id: string, version: string): Promise<PackRelease> =>
    once(`release:${id}@${version}`, async () => {
      await published(id, version);
      const data = await request(
        { kind: 'release', pack: id, version },
        fileUrl(id, version, 'dist/release.json', cdn),
        undefined,
        () =>
          new PackLoadError(
            'bad-release',
            id,
            version,
            `${packageName(id)}@${version} has no dist/release.json, so it isn't a pack release.`,
          ),
      );
      const manifest = isRecord(data) && isRecord(data.manifest) ? data.manifest : undefined;
      if (!manifest || manifest.id !== id || manifest.version !== version)
        throw new PackLoadError(
          'bad-release',
          id,
          version,
          `${packageName(id)}@${version}'s dist/release.json isn't the release of ${id} ${version}.`,
        );
      return data as unknown as PackRelease;
    });

  const text = (id: string, version: string, language: string) =>
    once(`text:${id}@${version}:${language}`, async () => {
      await published(id, version);
      if (!/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(language))
        throw new PackLoadError('invalid-pin', id, version, `"${language}" is not a language.`);
      const data = await request(
        { kind: 'text', pack: id, version },
        fileUrl(id, version, `dist/i18n/${language}.json`, cdn),
        undefined,
        () => null,
      );
      if (data === null) return {};
      if (!isRecord(data))
        throw new PackLoadError(
          'bad-release',
          id,
          version,
          `${id} ${version}'s text isn't readable.`,
        );
      return Object.fromEntries(
        Object.entries(data).filter((e): e is [string, string] => typeof e[1] === 'string'),
      );
    });

  async function resolve(pins: readonly Pin[]): Promise<PackRelease[]> {
    const pinned = await Promise.all(pins.map((p) => release(p.id, p.version)));
    const named = new Set(pins.map((p) => p.id));
    const out: PackRelease[] = [];
    const placed = new Set<string>();
    const place = async (pack: PackRelease, chain: string[]): Promise<void> => {
      const id = pack.manifest.id;
      if (placed.has(id) || chain.includes(id)) return;
      const deps = Object.entries(pack.manifest.dependencies ?? {}).filter(
        ([dep]) => !named.has(dep),
      );
      for (const [dep, range] of deps) {
        if (placed.has(dep)) continue;
        const known = await versions(dep);
        const version = semver.maxSatisfying(known.versions, String(range));
        if (!version)
          throw new PackLoadError(
            'version-not-published',
            dep,
            undefined,
            `${id} needs ${dep} ${String(range)}, and no published version of ${dep} matches.`,
          );
        await place(await release(dep, version), [...chain, id]);
      }
      placed.add(id);
      out.push(pack);
    };
    for (const pack of pinned) await place(pack, []);
    return out;
  }

  return { versions, release, text, resolve };
}
