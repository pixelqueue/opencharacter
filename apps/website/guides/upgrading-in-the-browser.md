# Upgrading in the browser

A website can upgrade a character without a server: import the engine, fetch the two releases of
each pack the character needs from a public CDN, and call `upgrade`. The character never leaves
the player's browser. This page shows how, and where to find the site's own tool that does it.

Read [Upgrading characters](upgrading-characters.md) first: it covers the `upgrade` call and its
report. This page covers only where the pieces come from.

## Try it

The site's [Upgrade a character](/tools/upgrade/) tool does all of this: drop a character file
in, pick the versions to move to, read the report and download the result. It's a static page;
the file stays on your device.

## What a pack package holds

Every official pack is an npm package, `@opencharacter/<pack ID>`, and every published version
holds its whole release as one JSON file:

| File                        | What                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `dist/release.json`         | The release `loadRuleset` takes: manifest, rules, content and every upgrade script |
| `dist/i18n/<language>.json` | The pack's text in its default language, for `@opencharacter/text`                 |

Plain JSON needs no build step, so any CDN that mirrors npm serves it as published.
[jsDelivr](https://www.jsdelivr.com/) does, at
`https://cdn.jsdelivr.net/npm/@opencharacter/<pack ID>@<version>/dist/release.json`, with CORS
open and an exact version cached as immutable. The npm registry lists a pack's versions, also
with CORS open: `https://registry.npmjs.org/@opencharacter%2F<pack ID>`.

## Fetch only what the character needs

`upgrade(from, to, character)` takes two rulesets: the one the character was saved with and the
one to move it to. For each pinned pack, fetch exactly two releases:

- **the pinned version**, for `from`: the engine computes the old sheet with it, for the report;
- **the target version**, for `to`. A pack's release carries all of its upgrade scripts, so the
  engine chains them from the pinned version to the target from this one release
  ([the `upgrade` call](../../../packages/spec/docs/upgrades.md#the-upgrade-call)). No version
  in between is needed.

A pack that depends on another (`draw-steel-monsters` on `draw-steel-heroes`) lists it in its
manifest's `dependencies`. A character usually pins both; when it doesn't, fetch the dependency
too, at the highest published version its range allows. Fetch both sides in parallel, and keep
what you fetched for the session: a target that equals the pin is the same file.

## The code

```ts
// The engine as one module: esm.sh's ?bundle inlines the JSON data it imports.
import { loadRuleset, upgrade } from 'https://esm.sh/@opencharacter/engine@0.4.1?bundle';

const CDN = 'https://cdn.jsdelivr.net/npm';

/** One published release, from the CDN; fetched once per page. */
const releases = new Map<string, Promise<any>>();
function release(id: string, version: string): Promise<any> {
  const key = `${id}@${version}`;
  let found = releases.get(key);
  if (!found) {
    found = fetch(`${CDN}/@opencharacter/${key}/dist/release.json`).then((response) => {
      if (!response.ok) throw new Error(`${key} isn't published (${response.status})`);
      return response.json();
    });
    releases.set(key, found);
  }
  return found;
}

/** Moves a character to the given versions: pack ID to version, the pinned one when left out. */
async function upgradeCharacter(character: any, targets: Record<string, string>) {
  const pins: { id: string; version: string }[] = character.packs;
  const [before, after] = await Promise.all([
    Promise.all(pins.map((p) => release(p.id, p.version))),
    Promise.all(pins.map((p) => release(p.id, targets[p.id] ?? p.version))),
  ]);
  const from = loadRuleset(before);
  const to = loadRuleset(after);
  if (!from.ok || !to.ok) throw new Error('a pack failed to load');
  return upgrade(from.ruleset, to.ruleset, character);
}

const result = await upgradeCharacter(character, { '5e-srd-5.1': '0.4.1' });
if (result.ok) console.log(result.report.steps.length, 'steps', result.pending.length, 'pending');
```

`character` is a parsed character file. The result is the `upgrade` call's, so show its report
and save `result.character` as [Upgrading characters](upgrading-characters.md#the-upgrade-call)
describes. This snippet leaves out dependencies the character doesn't pin; add them as above.

To list the versions a player can move to, read the registry's abbreviated metadata (header
`Accept: application/vnd.npm.install-v1+json`): its `versions` keys and its `dist-tags.latest`.
Leave out prereleases (`0.0.0-stage` is a placeholder) and versions below the pin, which
`upgrade` refuses with `no-upgrade-path`.

### Which engine

The engine must implement the spec of every file and release it reads: a newer character file
is refused with `character-spec-unsupported`, and a newer release with
`spec-version-unsupported`. Pin the engine's version and move it forward with your app.

- **From a bundler** (`pnpm add @opencharacter/engine`): the engine ships in your app's bundle,
  and only the packs come from the CDN. This is what the site's tool does: its engine is the one
  the site documents.
- **From a CDN**, as above: use esm.sh with `?bundle`. The engine imports two of the spec's JSON
  data files with an import attribute, which jsDelivr's `+esm` builds and esm.sh's unbundled
  modules don't carry over yet, so a browser refuses those.

Names in the report (fields, content, choices) come from the pack's text: fetch
`dist/i18n/<language>.json` beside the release and pass it to `@opencharacter/text`
([Showing text](showing-text.md)), as for a sheet.

## Next

- [Rolling dice](rolling-dice.md).
