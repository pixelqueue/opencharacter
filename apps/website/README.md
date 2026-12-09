# website

The documentation website, for app developers, pack authors and implementers: the apps and packs,
the app guides, the spec and the project pages, published as a static
[Astro Starlight](https://starlight.astro.build/) site on GitHub Pages at
https://opencharacterformat.org/. It is private (`@opencharacter/website`, `private: true`): the
site is deployed, the package is never published to npm.

- `pnpm website` (from the repo root) starts it at http://localhost:4321/.
- `pnpm build:website` builds it into `apps/website/dist/`, writes the files for agents, then
  checks every internal link and anchor. A broken link fails the build.
- The address is in `site.ts` (origin and base path); everything that builds a URL reads it.

## Where the pages come from

Nothing under `src/content/docs/` is written by hand. `scripts/sync-docs.ts` generates it from
the repo before every `dev` and `build`, so the Markdown in the repo stays the only source:

| Source                                               | Page                                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------------- |
| `home.md`                                            | The home page                                                        |
| `guides/*.md` (in this app)                          | `guides/…` (the guides README is `guides/`)                          |
| `packages/spec/docs/*.md`                            | `spec/…` (the spec README is `spec/`)                                |
| `glossary.md` (in this app)                          | `project/glossary`                                                   |
| `data/ecosystem.yaml` (in this app); every pack      | The home page's verified apps; its official packs                    |
| Each `@opencharacter/*` package's `package.json`     | `project/packages`, except the apps                                  |
| `CONTRIBUTING.md`, `AGENTS.md`, `CODE_OF_CONDUCT.md` | `project/contributing`, `…/working-in-the-repo`, `…/code-of-conduct` |
| `packages/spec/schemas/`                             | Served as-is under `schemas/0.4/`                                    |

Each page's title is its first `#` heading. Links between synced documents become site links;
links to anything else in the repo (schemas, packs, code) point at the file on GitHub.

To add a page, add the Markdown file in the repo and, for a new spec chapter, guide or project
page, its place in `scripts/sync-docs.ts`. The guides for app developers and the glossary are
written for the site itself, so they live here.

## Tools

The site's browser tools (`tools/`, in the sidebar's Tools group) are Astro pages in
`src/pages/tools/`, written by hand, with their code in `src/tools/`. They run entirely in the
visitor's browser: no server, and no character data leaves the page.

- **The engine** (and `@opencharacter/text`) is bundled into the page from the workspace's
  TypeScript sources, through the `@opencharacter/source` condition in `astro.config.mjs`. The
  version a tool runs is the one the site documents, and the site deploys after each release.
- **Packs** come from npm, any published version: `src/tools/packs.ts` lists a pack's versions
  (the npm registry, or jsDelivr's listing when the registry can't answer) and fetches a
  release's `dist/release.json` and text (`dist/i18n/<language>.json`) from jsDelivr. It fetches
  only what it's asked for, keeps each request for the session, resolves dependencies a
  character doesn't pin, and reports each request for a progress list. A new tool reuses it.
- **Upgrade a character** (`upgrade.astro`, `src/tools/upgrade.ts` for the steps and
  `upgrade-page.ts` for the page) runs the engine's `upgrade` call and words its report.

`test/tools.test.ts` covers the loader and the upgrade flow with every request answered in the
test (no network), and runs the [Upgrading in the browser](guides/upgrading-in-the-browser.md)
guide's code. `tsconfig.json` here type-checks `src/tools` and `test` with the DOM types.

## Search and agents

- **Descriptions.** Each synced page's meta description is its first paragraph of prose, cut to 160 characters (`describe` in `scripts/sync-docs.ts`).
- **Head.** `src/routeData.ts` (Starlight route middleware) gives the home page its title, type
  and JSON-LD (`WebSite`, `SoftwareSourceCode`), every doc page a `TechArticle` and breadcrumbs,
  and every page the social card. Each page links its Markdown copy (`rel="alternate"`).
- **Social card.** `public/og.png` is rendered from `og/card.html` by `pnpm -C apps/website og`
  (needs a Chromium in `CHROME`); it's committed, so builds don't need a browser.
- **Files for agents** (`scripts/agent-files.ts`, after the build, into `dist/`): every page as
  Markdown at its path plus `.md`; `llms.txt` (https://llmstxt.org) indexing them; `llms-full.txt`
  with every guide and spec chapter; `packs.json` with the official packs; and `robots.txt`.

## Look

The site uses JetBrains Mono for all text (SIL Open Font License 1.1, from Fontsource) and
Maragsâ Display by John David Maza for titles (`src/fonts/`, freeware). Both are bundled rather
than loaded from a font service, and set in `src/styles/site.css`.

Colors come from the project palette, also in `src/styles/site.css`, mapped onto Starlight's
color variables:

- **Dark mode:** dusk backgrounds, frost and neutral-blue text, lime accent.
- **Light mode:** a purp-200 background, dusk text, purp-600 accent.

A few steps the palette doesn't have are blends of two palette colors, including the muted text
color, which is blended so it meets WCAG AA contrast.

## Deploying

`.github/workflows/pages.yml` builds the site and deploys it to GitHub Pages. It runs in two
ways:

- **After a release.** The release workflow (`release.yml`) calls it once a run has published
  packages to npm, so the site always matches what's on npm. A push to `main` that publishes
  nothing (a "Version Packages" pull request opened or updated) deploys nothing, so unreleased
  work never goes live.
- **By hand**: Actions → Website → Run workflow, to redeploy without a release.

It needs Pages enabled with **GitHub Actions** as the source (repository settings → Pages). The
`github-pages` environment only takes deployments from `main`; both ways run there.

## License

[Apache 2.0](../../LICENSE), like the rest of the project; the bundled fonts keep their own
licenses (see Look).
