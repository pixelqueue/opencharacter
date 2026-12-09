import {
  type CharacterFile,
  computeSheet,
  type EngineError,
  loadRuleset,
  type PackRelease,
  type Ruleset,
  SPEC_VERSION,
  type spec,
  upgrade,
} from '@opencharacter/engine';
import { createText, type Text } from '@opencharacter/text';
import semver from 'semver';
import { type PackLoader, PackLoadError, type Pin } from './packs.ts';

// The "Upgrade a character" tool's steps, without the page: read a character file, offer target
// versions, then load the two rulesets and run `upgrade`, and word its report with
// @opencharacter/text. The page (upgrade-page.ts) only renders what these return.

export type Messages = Record<string, string>;

export type ReadResult =
  | { ok: true; character: CharacterFile; pins: Pin[] }
  | { ok: false; message: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Parses a character file and reads what it pins. */
export function readCharacter(source: string): ReadResult {
  let data: unknown;
  try {
    data = JSON.parse(source);
  } catch (error) {
    return { ok: false, message: `This isn't JSON: ${(error as Error).message}` };
  }
  if (!isRecord(data))
    return { ok: false, message: 'This JSON is not a character file: it should be an object.' };
  if (typeof data.specVersion !== 'string' || !semver.valid(data.specVersion))
    return {
      ok: false,
      message: 'This JSON is not a character file: it has no valid `specVersion`.',
    };
  if (!Array.isArray(data.packs) || data.packs.length === 0)
    return {
      ok: false,
      message: 'This character file pins no packs (`packs` is missing or empty).',
    };
  const pins: Pin[] = [];
  for (const [i, pin] of data.packs.entries()) {
    if (!isRecord(pin) || typeof pin.id !== 'string' || typeof pin.version !== 'string')
      return {
        ok: false,
        message: `Pack ${i + 1} in \`packs\` needs an \`id\` and a \`version\`.`,
      };
    pins.push({ id: pin.id, version: pin.version });
  }
  return { ok: true, character: data as unknown as CharacterFile, pins };
}

/** Text for engine errors with no ruleset at hand: the spec's standard text only. */
export const specOnlyText = (specText: Messages): Text =>
  createText({ languages: ['en'], packs: {}, spec: { en: specText } });

/** `character-spec-unsupported` when the file is from a newer spec than the bundled engine. */
export function specTooNew(character: CharacterFile): EngineError | undefined {
  if (!semver.gt(character.specVersion, SPEC_VERSION)) return undefined;
  return {
    code: 'character-spec-unsupported',
    data: { specVersion: character.specVersion, implements: SPEC_VERSION },
    path: '/specVersion',
  };
}

export interface TargetChoice {
  id: string;
  pinned: string;
  /** Published versions at or above the pinned one, newest first. */
  versions: string[];
  latest: string;
}

/** For each pin, the versions it can move to (one registry request per pack). */
export async function targetChoices(
  loader: PackLoader,
  pins: readonly Pin[],
): Promise<{ choices: TargetChoice[]; errors: PackLoadError[] }> {
  const settled = await Promise.allSettled(pins.map((p) => loader.versions(p.id)));
  const choices: TargetChoice[] = [];
  const errors: PackLoadError[] = [];
  settled.forEach((result, i) => {
    const pin = pins[i] as Pin;
    if (result.status === 'rejected') {
      errors.push(asLoadError(result.reason, pin));
      return;
    }
    const { versions, latest } = result.value;
    if (!versions.includes(pin.version)) {
      errors.push(
        new PackLoadError(
          'version-not-published',
          pin.id,
          pin.version,
          `The character pins ${pin.id} ${pin.version}, which isn't published. Published versions: ${versions.join(', ')}.`,
        ),
      );
      return;
    }
    const later = versions.filter((v) => semver.gte(v, pin.version)).toReversed();
    choices.push({
      id: pin.id,
      pinned: pin.version,
      versions: later,
      latest: semver.gte(latest, pin.version) ? latest : pin.version,
    });
  });
  return { choices, errors };
}

function asLoadError(error: unknown, pin?: Pin): PackLoadError {
  if (error instanceof PackLoadError) return error;
  return new PackLoadError('network', pin?.id ?? '', pin?.version, String(error));
}

export interface ValueLine {
  field: string;
  name: string;
  /** Shown on the old sheet or the new one; else a helper or a value the character doesn't use. */
  shown: boolean;
  before?: string;
  after?: string;
}

export interface StepLine {
  pack: string;
  from: string;
  to: string;
  text: string;
}

export interface WordedReport {
  packs: { id: string; name: string; from: string; to: string }[];
  /** Every field whose value changed, sorted by field ID. */
  values: ValueLine[];
  steps: StepLine[];
  spec?: { from: string; to: string; steps: string[] };
  homebrew: string[];
  errors: string[];
  pending: string[];
}

export type UpgradeOutcome =
  | { ok: true; character: CharacterFile; report: WordedReport; raw: spec.UpgradeOutput }
  | { ok: false; errors: string[] };

export interface RunOptions {
  loader: PackLoader;
  character: CharacterFile;
  /** Pack ID → target version; a pin left out stays at its version. */
  targets: Readonly<Record<string, string>>;
  /** The spec's standard text in English (`packages/spec/i18n/en.yaml`). */
  specText: Messages;
}

/**
 * Fetches the releases the upgrade needs, the pinned ones and the targets (each target release
 * carries every upgrade script, so no version between is needed), loads both rulesets and runs
 * `upgrade`.
 */
export async function runUpgrade(options: RunOptions): Promise<UpgradeOutcome> {
  const { loader, character, targets, specText } = options;
  const plain = specOnlyText(specText);
  const tooNew = specTooNew(character);
  if (tooNew) return { ok: false, errors: [plain.error(tooNew)] };
  const fromPins = character.packs.map((p) => ({ id: p.id, version: p.version }));
  const toPins = fromPins.map((p) => ({ id: p.id, version: targets[p.id] ?? p.version }));

  let fromReleases: PackRelease[];
  let toReleases: PackRelease[];
  try {
    [fromReleases, toReleases] = await Promise.all([
      loader.resolve(fromPins),
      loader.resolve(toPins),
    ]);
  } catch (error) {
    return { ok: false, errors: [asLoadError(error).message] };
  }
  const from = load(fromReleases, 'pinned', plain);
  if (!from.ok) return from;
  const to = load(toReleases, 'target', plain);
  if (!to.ok) return to;

  const messages = async (releases: PackRelease[]) =>
    Object.fromEntries(
      await Promise.all(
        releases.map(
          async (r) =>
            [
              r.manifest.id,
              await loader
                .text(r.manifest.id, r.manifest.version, r.manifest.defaultLanguage ?? 'en')
                .catch(() => ({})),
            ] as const,
        ),
      ),
    );
  const [fromText, toText] = await Promise.all([messages(fromReleases), messages(toReleases)]);
  const before = textFor(from.ruleset, fromText, specText);
  // The new names first; a name only the old text has (a removed item's) still reads.
  const merged = Object.fromEntries(
    Object.keys({ ...fromText, ...toText }).map((id) => [id, { ...fromText[id], ...toText[id] }]),
  );
  const after = textFor(to.ruleset, merged, specText);

  const result = upgrade(from.ruleset, to.ruleset, character);
  if (!result.ok) return { ok: false, errors: result.errors.map((e) => plain.error(e)) };
  const report = word(result, character, from.ruleset, to.ruleset, before, after);
  return { ok: true, character: result.character, report, raw: result };
}

function load(
  releases: PackRelease[],
  side: 'pinned' | 'target',
  text: Text,
): { ok: true; ruleset: Ruleset } | { ok: false; errors: string[] } {
  const loaded = loadRuleset(releases);
  if (loaded.ok) return loaded;
  const names = releases.map((r) => `${r.manifest.id} ${r.manifest.version}`).join(', ');
  return {
    ok: false,
    errors: [
      `This engine (spec ${SPEC_VERSION}) couldn't load the ${side} packs (${names}):`,
      ...loaded.errors.map((e) => `${text.error(e)}${detail(e)}`),
    ],
  };
}

/** The pack and the thing a load error is about, for a reader who reports it. */
function detail(error: EngineError): string {
  const data = (error.data ?? {}) as Record<string, unknown>;
  const parts = ['pack', 'formula', 'where', 'cause']
    .filter((k) => typeof data[k] === 'string')
    .map((k) => `${k}: ${String(data[k])}`);
  return parts.length > 0 ? ` (${parts.join('; ')})` : '';
}

function textFor(ruleset: Ruleset, packs: Record<string, Messages>, specText: Messages): Text {
  return createText({
    languages: ['en'],
    packs: { en: packs },
    spec: { en: specText },
    contentTypes: ruleset.contentTypes,
    content: ruleset.content,
    display: ruleset.rules.display,
    enumOrigins: ruleset.enumOrigins,
    optionOrigins: ruleset.optionOrigins,
    familyOrigins: ruleset.familyOrigins,
    scopes: ruleset.packs,
  });
}

type Literal = spec.Literal;

/** A field's value in words: names for content, tags and enum values. */
export function formatValue(text: Text, ruleset: Ruleset, field: string, value: Literal): string {
  if (Array.isArray(value))
    return value.length === 0
      ? 'none'
      : value.map((v) => formatValue(text, ruleset, field, v as Literal)).join(', ');
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    const def = ruleset.fields[field] as { type?: string } | undefined;
    if (def?.type === 'enum') return text.fieldValue(field, value);
    if (value.includes(':')) return text.setMember(value);
    return value;
  }
  return JSON.stringify(value);
}

const qualify = (pack: string, id: string) => (id.includes(':') ? id : `${pack}:${id}`);

/** One upgrade step in words, old names from `before` and new ones from `after`. */
export function describeStep(
  step: spec.UpgradeStep,
  pack: string,
  before: Text,
  after: Text,
): string {
  const q = (id: string | undefined) => qualify(pack, id ?? '');
  const content = (t: Text, id: string | undefined) => `"${t.content(q(id))}"`;
  const field = (t: Text, id: string | undefined) => `"${t.field(q(id))}"`;
  const on = (s: spec.UpgradeStep) =>
    s.item ? ` on ${content(after, s.item)}` : s.type ? ` on ${after.type(q(s.type))}` : '';
  const choice = (s: spec.UpgradeStep) =>
    `choice "${s.choice ?? s.from ?? ''}"${s.owner ? ` of ${content(before, s.owner.split('/')[0])}` : ''}`;
  switch (step.op) {
    case 'renameContent':
      return `${content(before, step.from)} is now ${content(after, step.to)}.`;
    case 'removeContent':
      return `${content(before, step.id)} was removed from the game.`;
    case 'changeContentType':
      return `${content(after, step.id)} moved from ${before.type(q(step.from))} to ${after.type(q(step.to))}.`;
    case 'grantsToCopies':
      return `Content granted${on(step)} became items of its own on the sheet.`;
    case 'renameField':
      return `${field(before, step.from)} is now ${field(after, step.to)}.`;
    case 'removeField':
      return `${field(before, step.field)} was removed; its saved value was dropped.`;
    case 'setDefault':
      return `${field(after, step.field)} was given a value.`;
    case 'mapValues':
      return `${field(after, step.field)}'s saved value was mapped to a new one.`;
    case 'renameState':
      return `Saved state "${step.from}"${on(step)} is now "${step.to}".`;
    case 'removeState':
      return `Saved state "${step.key}"${on(step)} was dropped.`;
    case 'moveState':
      return `Saved state "${step.from}"${on(step)} moved${step.grant ? ` to ${content(after, step.grant)}` : typeof step.option === 'string' ? ` to the pick of ${content(after, step.option)}` : step.option !== undefined ? ` to pick ${step.option}` : ''}.`;
    case 'stateToField':
      return `Saved state "${step.from}"${on(step)} became the item's field "${step.to ?? step.from}".`;
    case 'renameChoice':
      return `The ${choice(step)} is now "${step.to}".`;
    case 'removeChoice':
      return `The ${choice(step)} was removed, with its picks.`;
    case 'renameOption':
      return step.to
        ? `In the ${choice(step)}, the pick ${content(before, step.from)} is now ${content(after, step.to)}.`
        : `In the ${choice(step)}, the pick ${content(before, step.from)} was removed.`;
    case 'requireChoice':
      return `The ${choice(step)} now needs a pick.`;
    case 'renameContentType':
      return `Content type ${before.type(q(step.from))} is now ${after.type(q(step.to))}.`;
    case 'renameItemField':
      return `Item field "${step.from}" is now "${step.to}".`;
    case 'removeItemField':
      return `Item field "${step.from ?? step.key ?? ''}" was removed.`;
    case 'mapItemValues':
      return `An item field's values were mapped to new ones.`;
    case 'renameTag':
      return `Tag "${step.from}" is now "${step.to}".`;
    case 'renameAction':
      return `Action "${step.from}" is now "${step.to}".`;
    case 'adoptStandard':
      return `An item became the standard copy of ${content(after, step.item)}.`;
    default:
      return `${(step as { op: string }).op}: ${JSON.stringify(step)}`;
  }
}

/** A spec upgrade step in words. */
export function describeSpecStep(entry: { version: string; step: spec.SpecUpgradeStep }): string {
  const s = entry.step as { op: string; from?: string; to?: string; path?: string };
  const what =
    s.op === 'move'
      ? `moved ${s.from} to ${s.to}`
      : s.op === 'remove'
        ? `removed ${s.path}`
        : s.op === 'add'
          ? `added ${s.path}`
          : `${s.op} ${JSON.stringify(s)}`;
  return `Spec ${entry.version}: ${what}.`;
}

const samePath = (a: spec.ChoicePath, b: spec.ChoicePath) =>
  (a.entry ?? '') === (b.entry ?? '') && JSON.stringify(a.choice) === JSON.stringify(b.choice);

function word(
  result: Extract<ReturnType<typeof upgrade>, { ok: true }>,
  original: CharacterFile,
  from: Ruleset,
  to: Ruleset,
  before: Text,
  after: Text,
): WordedReport {
  const { report } = result;
  const values = report.values.map((v): ValueLine => {
    const known = to.fields[v.field] ? after : before;
    return {
      field: v.field,
      name: known.field(v.field),
      shown: v.shownBefore === true || v.shownAfter === true,
      ...(v.before === undefined ? {} : { before: formatValue(before, from, v.field, v.before) }),
      ...(v.after === undefined ? {} : { after: formatValue(after, to, v.field, v.after) }),
    };
  });
  const choices = computeSheet(to, result.character).choices;
  const copies = [...(result.character.features ?? []), ...(result.character.inventory ?? [])];
  const pending = result.pending.map((p) => {
    const listed = choices.find((c) => samePath(c.path, p.path));
    const prompt = listed ? after.choicePrompt(listed) : p.path.choice.join(' / ');
    const copy = p.path.entry ? copies.find((c) => c.id === p.path.entry) : undefined;
    const owner = copy
      ? ` (${after.content(copy.item)})`
      : p.path.entry
        ? ` (${p.path.entry})`
        : '';
    return `${prompt}${owner}`;
  });
  return {
    packs: original.packs.map((pin) => ({
      id: pin.id,
      name: after.pack(pin.id),
      from: pin.version,
      to: result.character.packs.find((p) => p.id === pin.id)?.version ?? pin.version,
    })),
    values,
    steps: report.steps.map((s) => ({
      pack: s.pack,
      from: s.from,
      to: s.to,
      text: describeStep(s.step, s.pack, before, after),
    })),
    ...(report.spec
      ? {
          spec: {
            from: report.spec.from,
            to: result.character.specVersion,
            steps: report.spec.steps.map(describeSpecStep),
          },
        }
      : {}),
    homebrew: report.homebrew.map(
      (h) => `${h.path}: ${describeStep(h.step, 'homebrew', before, after)}`,
    ),
    errors: report.errors.map((e) => after.error(e)),
    pending,
  };
}
