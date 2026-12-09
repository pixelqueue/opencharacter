// Pack text and the spec's standard text for the player's languages, ICU-formatted, falling back
// to any language the bundle holds.

import { IntlMessageFormat } from 'intl-messageformat';
import type { EngineError, RollItem, RollSummary, RulesIssue } from '@opencharacter/spec';
import {
  blockArgument,
  headlineArgument,
  holdsTag,
  messageArguments,
  spellTag,
  type BlockArgument,
  type HeadlineArgument,
} from './block.ts';
import { diceText, type DiceLike, type Repeat } from './dice.ts';
import {
  actionKey,
  addedOptionKey,
  addedParamKey,
  addedParamValueKey,
  bandKey,
  blockKey,
  choicePromptKey,
  contentKey,
  doneKey,
  donePendingKey,
  fieldKey,
  fieldValueKey,
  inlineOptionKey,
  issueChoicePromptKeys,
  issueKey,
  packKey,
  prerequisiteOwner,
  paramKey,
  paramValueKey,
  situationalKey,
  situationalValueKey,
  stateValueKey,
  stepKey,
  tagKey,
  templateFieldKey,
  typeBlockKey,
  typeFieldKey,
  typeKey,
  valueKey,
  writtenOptionKey,
  contentOptionKey,
  type ChoiceRef,
  split,
  type MessageRef,
} from './keys.ts';

/** One language's messages: a flat map of key to ICU message. */
export type Messages = Readonly<Record<string, string>>;

/** Values for a message's ICU arguments. Lists are joined; other non-primitives are left out. */
export type Args = Readonly<Record<string, unknown>>;

export interface TextOptions {
  /** Languages in lookup order, the player's first; the first sets number and plural rules. */
  languages: readonly string[];
  /** Pack text by language, then pack ID (`@opencharacter/packs/i18n/<lang>`); homebrew under `homebrew`. */
  packs: Readonly<Record<string, Readonly<Record<string, Messages>>>>;
  /** The spec's standard text by language (`{ en: specEn }`). */
  spec: Readonly<Record<string, Messages>>;
  /** `ruleset.contentTypes`, for blocks' field defaults; else pass the type to `contentBlock`. */
  contentTypes?: Readonly<Record<string, BlockType>>;
  /** `ruleset.content`: a headline's content of a type; the text of a content type's actions. */
  content?: Readonly<Record<string, HeadlineItem>>;
  /** Field display hints (`ruleset.rules.display`), for a headline's `field_<field>_text`. */
  display?: { fields?: Readonly<Record<string, FieldHint>> } | undefined;
  /** `ruleset.enumOrigins`: the pack whose text names a value another pack's open enum gained. */
  enumOrigins?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** `ruleset.optionOrigins`: the pack whose text names an option another pack's choice gained. */
  optionOrigins?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** `ruleset.familyOrigins`: the pack whose text names a value another pack's family gained. */
  familyOrigins?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /**
   * `ruleset.packs`: each pack's scope (itself, then its dependencies, nearest first), where a
   * tag the pack doesn't name is looked for first.
   */
  scopes?: readonly { id: string; scope: readonly string[] }[];
}

export interface HeadlineItem {
  type?: string;
  fields?: Readonly<Record<string, unknown>>;
  tags?: readonly string[];
}

export interface FieldHint {
  format?: unknown;
  unit?: string;
  /** The pack whose rules give the hint, whose text names its unit. */
  pack?: string;
}

/** computeSheet's output, the parts a headline reads. */
export interface HeadlineSheet {
  values: Readonly<Record<string, { value?: unknown }>>;
  activations?: readonly { item: string; entry?: string; via: string; scope?: string }[];
  copies?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  activationValues?: readonly { activation: number; values: Readonly<Record<string, unknown>> }[];
}

export interface CharacterCopy {
  id: string;
  item: string;
  templates?: readonly string[];
  fields?: Readonly<Record<string, unknown>>;
  state?: Readonly<Record<string, unknown>>;
}

export interface HeadlineCharacter {
  packs?: readonly { id: string }[];
  features?: readonly CharacterCopy[];
  inventory?: readonly CharacterCopy[];
  homebrew?: unknown;
}

export interface HeadlineOptions {
  /**
   * The names of the characters filling the link slots, by slot ID (qualified or local), for a
   * headline's `link_<slot>`. The app holds characters' names; the format doesn't.
   */
  links?: Readonly<Record<string, string>>;
}

export interface CopyRef {
  item: string;
  templates?: readonly string[];
  /** computeSheet's `copyNames[id]`; replaces the item's name when non-empty. */
  name?: string | undefined;
}

/** A content item as the ruleset holds it; `id` and `type` qualified, or local to `pack`. */
export interface BlockItem {
  id: string;
  pack?: string;
  /** The content type, or `template`. */
  type: string;
  fields?: Readonly<Record<string, unknown>>;
  tags?: readonly string[];
  /** A template's `appliesTo`: the (first) type names the template's `{name}`. */
  appliesTo?: { type?: string } | readonly { type?: string }[];
}

/**
 * A copy of the item, or picked or granted content: `computed` is computeSheet's
 * `copies[<entry>]`, or the content's `activationValues` entry's `values`.
 */
export interface BlockCopy {
  templates?: readonly string[];
  /** The merged item's tags (computeSheet's `templated`), in place of the item's. */
  tags?: readonly string[];
  fields?: Readonly<Record<string, unknown>>;
  state?: Readonly<Record<string, unknown>>;
  computed?: Readonly<Record<string, unknown>>;
}

export interface BlockType {
  fields?: Readonly<Record<string, { default?: unknown }>>;
}

/** Where an option was offered, so its kind can be told from its ID. */
export interface OptionContext {
  /** `needs.action`: its written options' key root. */
  action?: string;
  /** `needs.content`: the content whose own text names a value first. */
  content?: string;
  /** `needs.choice`: its inline options' and values' key root. */
  choice?: ChoiceRef;
  /** The character's copies by instance ID, for a step over copies. */
  copies?: Readonly<Record<string, CopyRef>>;
  /** Whether an ID is content; defaults to "has a pack prefix". */
  isContent?: (id: string) => boolean;
}

export interface RollTarget {
  band: string;
  name: string;
  /** The band is the roll's success threshold: what the roll needs. */
  success?: true;
  /**
   * The pack's band condition, else the spec's `compare.<code>` text per test. Absent when the
   * condition isn't plain comparisons, or the band holds regardless of the roll.
   */
  condition?: string;
}

/** Lookups fall back to the ID (or value) when no language has the key, unless noted. */
export interface Text {
  readonly languages: readonly string[];
  /** `undefined` when no language has the key. */
  message(pack: string, key: string, args?: Args): string | undefined;
  specMessage(key: string, args?: Args): string | undefined;
  lookup(ref: MessageRef, args?: Args): string | undefined;
  pack(id: string): string;
  /** `{ base }` for a template. */
  content(id: string, args?: Args): string;
  /** Its own `name` when non-empty, else its item's, then each template's with `{base}`. */
  copy(copy: CopyRef): string;
  /** `name` is the field's `name` from computeSheet, the text's `{name}`. */
  field(id: string, options?: { short?: boolean; name?: string | undefined }): string;
  fieldValue(id: string, value: string): string;
  /** `action` as in `needs.action`. A parameter with its own `label` key: use `lookup`. */
  param(action: string, param: string): string;
  paramDescription(action: string, param: string): string | undefined;
  paramValue(action: string, param: string, value: string): string;
  /** A parameter a `params` effect adds: `addedBy` as describeAction gives it. */
  addedParam(addedBy: string, param: string): string;
  addedParamDescription(addedBy: string, param: string): string | undefined;
  addedParamValue(addedBy: string, param: string, value: string): string;
  type(id: string): string;
  typeField(type: string, field: string): string;
  typeFieldDescription(type: string, field: string): string | undefined;
  /** `id` is `<pack>:<name>`. */
  templateField(id: string): string;
  templateFieldDescription(id: string): string | undefined;
  /**
   * `id` qualified, or local with `pack` the pack to look in; a tag that pack doesn't name (a
   * dependency's) is looked up in its scope (`scopes`), then in the other packs.
   */
  tag(id: string, pack?: string): string;
  /** A set field's member or a stored value: content, else a field, else a tag, else the ID. */
  setMember(id: string, pack?: string): string;
  action(id: string): string;
  /** From the choice's owner (never its path), `{slot}` filled for a slot. */
  choicePrompt(choice: ChoiceRef): string;
  /** Else the action's name. */
  stepPrompt(need: { action: string; step: string }): string;
  /** Else the action's name. */
  stepName(need: { action: string; step: string }): string;
  /**
   * An option's label, whatever its kind: `#done`, an added option, content, a copy (in
   * `context.copies`), an inline option or value of `context.choice`, or a written option of
   * `context.action`. A value or written option without its own text is named as `setMember`.
   */
  option(id: string | number, context?: OptionContext): string;
  /**
   * A choice option's description (Markdown), `undefined` when the pack has none:
   * `<owner>.choices.<choice>.options.<id>.description`, optional for an inline option and for a
   * value choice's value alike. Read in the owner's pack, or in the pack that added the option
   * (`optionOrigins`).
   */
  optionDescription(choice: ChoiceRef, id: string | number): string | undefined;
  band(bandSet: string, band: string): string;
  /** The bands a roll summary can still reach. */
  rollTargets(summary: RollSummary): RollTarget[];
  /**
   * "2d100, keep lowest", "4dF"; flat items are left out. With `repeat` (a dice pause's), the
   * roll made more than once: "2d6, rolled twice, keep the lower total".
   */
  dice(items: readonly DiceLike[], repeat?: Repeat): string;
  /** The whole roll: the dice, then the flat items' sum, "2d10 + 25"; `repeat` as for `dice`. */
  roll(items: readonly DiceLike[], repeat?: Repeat): string;
  /**
   * One roll item as a part of the roll: "2d10", "-1d4", "+5", "-2". A band set's item (a roll's
   * log entry, last) names the tallies behind it in its set's pack (`tallies.<name>.part`, else
   * `tallies.<name>.name`, else the name): "+2 (edge)".
   */
  rollPart(item: RollItem): string;
  value(type: string, name: string, value: string, of?: 'fields' | 'state'): string;
  /**
   * A state key's name: the item's own (`<item>.state.<key>.name`), else its type's. `type`
   * defaults to the item's in `content`.
   */
  state(item: string, key: string, type?: string): string;
  /** The item's own state value names first, else its type's; `type` as for `state`. */
  stateValue(item: string, key: string, value: string, type?: string): string;
  /** A choice with its own `label` key: use `lookup`. */
  situational(id: string): string;
  situationalValue(id: string, value: string): string;
  /**
   * Markdown: the item's own block, else its type's, filled from the item, the copy and the
   * type's field defaults. A template has only its own block. `undefined` when none formats.
   */
  contentBlock(item: BlockItem, copy?: BlockCopy, type?: BlockType): string | undefined;
  /**
   * Markdown: the block and the description, either alone; `undefined` when neither. The
   * description takes a block's arguments.
   */
  contentCard(item: BlockItem, copy?: BlockCopy, type?: BlockType): string | undefined;
  /**
   * The item's description, or with `text` its named text (`<item>.texts.<text>`), filled with a
   * block's arguments (`{self_<name>}` from `copy`); `undefined` when it has none.
   */
  contentText(
    item: BlockItem,
    copy?: BlockCopy,
    type?: BlockType,
    text?: string,
  ): string | undefined;
  /**
   * One line of plain text from the last of the character's packs with a `headline` (homebrew
   * last). `undefined` when none has one, it doesn't format, or it words nothing yet.
   */
  headline(
    sheet: HeadlineSheet,
    character?: HeadlineCharacter,
    options?: HeadlineOptions,
  ): string | undefined;
  /**
   * The pack's own text, else the spec's; an engine error words as the error, else as its
   * `data.message`, else `errors.other`.
   * A prerequisite's own text, a phrase, is wrapped with its owner's name
   * (`issues.prerequisite-not-met.owner`): "Terrain Scout requires: Scout Dedication".
   */
  issue(issue: RulesIssue | EngineError): string;
  /**
   * The spec's text, by the variant its data picks (`errors.out-of-range.min`,
   * `errors.out-of-range.exact`, `errors.wrong-type.values`, `errors.invalid-option.param`, `.field`
   * and `.target`,
   * `errors.safety-limit-exceeded.<limit>`); a code without text, or whose text misses an
   * argument, as its `data.message` when it has one, else `errors.other`. Neither names the code:
   * log `code` and `data` for developers.
   */
  error(error: EngineError | RulesIssue): string;
}

type Found = { message: string; language: string };

const empty: Messages = {};

/** Builds a text bundle for a language order from pack text and the spec's standard text. */
export function createText(options: TextOptions): Text {
  const languages = [...options.languages];
  const locale = languages[0] ?? 'en';
  const order = (byLanguage: Readonly<Record<string, unknown>>): string[] => [
    ...languages,
    ...Object.keys(byLanguage).filter((l) => !languages.includes(l)),
  ];
  const packOrder = order(options.packs);
  const specOrder = order(options.spec);
  const cache = new Map<string, IntlMessageFormat>();

  const findPack = (pack: string, key: string): Found | undefined => {
    for (const language of packOrder) {
      const message = (options.packs[language]?.[pack] ?? empty)[key];
      if (message !== undefined) return { message, language };
    }
    return undefined;
  };
  const findSpec = (key: string): Found | undefined => {
    for (const language of specOrder) {
      const message = (options.spec[language] ?? empty)[key];
      if (message !== undefined) return { message, language };
    }
    return undefined;
  };

  const format = (
    found: Found | undefined,
    args: Args = {},
    strict = false,
  ): string | undefined => {
    if (!found) return undefined;
    const id = `${found.language}\u0000${found.message}`;
    let compiled = cache.get(id);
    try {
      if (!compiled) {
        compiled = new IntlMessageFormat(found.message, found.language, undefined, {
          ignoreTag: true,
        });
        cache.set(id, compiled);
      }
      const out = compiled.format(icuArgs(args, found.language));
      return Array.isArray(out) ? out.join('') : String(out);
    } catch {
      // A message that doesn't parse, or misses an argument: show it as written.
      return strict ? undefined : found.message;
    }
  };

  const message = (pack: string, key: string, args?: Args) => format(findPack(pack, key), args);
  const specMessage = (key: string, args?: Args) => format(findSpec(key), args);
  // The error's own message where it has one, else `errors.other`.
  const unworded = ({ code, data }: EngineError | RulesIssue) =>
    typeof data?.message === 'string' && data.message.trim()
      ? data.message
      : (specMessage('errors.other', { code }) ?? code);
  // An action a content type gives its items is keyed under the type: `<item>.actions.<action>…`
  // falls back to `types.<type>.<action>…`, the type found through `options.content`.
  const typeActionRef = (ref: MessageRef): MessageRef | undefined => {
    const at = ref.pack === null ? -1 : ref.key.indexOf('.actions.');
    if (at <= 0) return undefined;
    const typeId = options.content?.[`${ref.pack}:${ref.key.slice(0, at)}`]?.type;
    if (typeId === undefined) return undefined;
    const [pack, local] = split(typeId);
    return { pack, key: `types.${local}.${ref.key.slice(at + '.actions.'.length)}` };
  };
  const lookup = (ref: MessageRef, args?: Args): string | undefined => {
    if (ref.pack === null) return specMessage(ref.key, args);
    const own = message(ref.pack, ref.key, args);
    if (own !== undefined) return own;
    const typed = typeActionRef(ref);
    return typed ? message(typed.pack as string, typed.key, args) : undefined;
  };

  const content = (id: string, args?: Args) => lookup(contentKey(id), args) ?? id;
  // A value added to an open enum is named by the adding pack, under the enum's own key.
  const enumValue = (ref: MessageRef, value: string): string | undefined => {
    const own = lookup(ref);
    if (own !== undefined || ref.pack === null) return own;
    const at = /^(.*)\.values\.[^.]+\.name$/.exec(ref.key)?.[1];
    const origin = at ? options.enumOrigins?.[`${ref.pack}:${at}`]?.[value] : undefined;
    return origin === undefined ? undefined : message(origin, ref.key);
  };
  // A value another pack added to a family is named by that pack, under the action's own key.
  const familyValue = (key: string, value: string): string | undefined => {
    for (const origins of Object.values(options.familyOrigins ?? {})) {
      const origin = origins[value];
      const found = origin === undefined ? undefined : message(origin, key);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  // `<item>#<option>` a content type adds: named by the type, found through `options.content`.
  const lookupTypeOption = (option: string) => {
    const hash = option.lastIndexOf('#');
    const typeId = options.content?.[option.slice(0, hash)]?.type;
    if (typeId === undefined) return undefined;
    const [pack, local] = split(typeId);
    return message(pack, `types.${local}.options.${option.slice(hash + 1)}.name`);
  };
  const field = (id: string, opts?: { short?: boolean; name?: string | undefined }) => {
    const args = { name: opts?.name ?? '' };
    const out =
      (opts?.short ? lookup(fieldKey(id, true), args) : undefined) ?? lookup(fieldKey(id), args);
    return out === undefined ? id : out.trim() || id;
  };
  const type = (id: string) => lookup(typeKey(id)) ?? id;
  const scopes = new Map((options.scopes ?? []).map((p) => [p.id, p.scope]));
  // Tags are shared by every pack: one a dependency declares is named there, so a tag the pack
  // doesn't name is looked up in its dependencies, nearest first, then in the other packs, the
  // player's language first.
  const tagName = (id: string, pack?: string): string | undefined => {
    const ref = tagKey(id, pack);
    const own = lookup(ref);
    if (own !== undefined || !ref.pack) return own;
    for (const dependency of scopes.get(ref.pack) ?? []) {
      const found = dependency === ref.pack ? undefined : message(dependency, ref.key);
      if (found !== undefined) return found;
    }
    for (const language of packOrder)
      for (const [other, messages] of Object.entries(options.packs[language] ?? {})) {
        const found = other === ref.pack ? undefined : messages[ref.key];
        if (found !== undefined) return format({ message: found, language });
      }
    return undefined;
  };
  const tag = (id: string, pack?: string) => tagName(id, pack) ?? id;
  const setMember = (id: string, pack?: string) => {
    const qualified = id.includes(':') || !pack ? id : `${pack}:${id}`;
    return lookup(contentKey(qualified)) ?? lookup(fieldKey(qualified)) ?? tagName(id, pack) ?? id;
  };
  const action = (id: string) => lookup(actionKey(id)) ?? id;
  const value = (typeId: string, name: string, v: string, of: 'fields' | 'state' = 'fields') =>
    enumValue(valueKey(typeId, name, v, of), v) ?? v;

  const blockArgs = (
    template: string,
    item: BlockItem,
    qid: string,
    typeId: string,
    copy: BlockCopy | undefined,
    typeDef: BlockType | undefined,
    nested = false,
  ): Args | undefined => {
    const parsed = messageArguments(template);
    if (!parsed.ok) return undefined;
    const pack = split(qid)[0];
    // A template's fields are formulas over the item it's applied to: only literal numbers and
    // booleans are values of its own.
    const isTemplate = item.type === 'template';
    const itemTags = copy?.tags ?? item.tags ?? [];
    const written = (name: string): unknown => {
      const v = item.fields?.[name];
      return isTemplate && typeof v !== 'number' && typeof v !== 'boolean' ? undefined : v;
    };
    const fieldValue = (name: string): unknown =>
      copy?.fields?.[name] ?? written(name) ?? typeDef?.fields?.[name]?.default;
    const isField = (name: string) =>
      (typeDef?.fields !== undefined && Object.hasOwn(typeDef.fields, name)) ||
      fieldValue(name) !== undefined;
    const names = (v: unknown, of: 'fields' | 'state', name: string): unknown => {
      if (Array.isArray(v)) return v.map((x) => names(x, of, name));
      const own =
        v === undefined || v === null
          ? undefined
          : ((of === 'state'
              ? enumValue(stateValueKey(qid, name, String(v)), String(v))
              : undefined) ?? enumValue(valueKey(typeId, name, String(v), of), String(v)));
      if (own !== undefined || typeof v !== 'string') return own ?? v;
      return setMember(v, pack);
    };
    const read = (a: BlockArgument): unknown => {
      switch (a.kind) {
        case 'name': {
          if (isTemplate) {
            // A template's name on its type's name: "Flaming Weapon".
            const applies = item.appliesTo;
            const on = Array.isArray(applies)
              ? applies[0]?.type
              : (applies as { type?: string })?.type;
            const base = on ? type(on.includes(':') || !pack ? on : `${pack}:${on}`) : '';
            return content(qid, { base });
          }
          return copy?.templates
            ? text.copy({ item: qid, templates: copy.templates })
            : content(qid);
        }
        case 'tags':
          return a.names ? itemTags.map((t) => tag(t, pack)) : itemTags;
        case 'text':
          // A named text takes the same arguments, but not another named text's.
          return nested
            ? lookup(contentKey(qid, `texts.${a.text}`))
            : itemText(item, `texts.${a.text}`, copy, typeDef, true);
        case 'self': {
          const v = copy?.computed?.[a.key] ?? copy?.state?.[a.key];
          return a.names ? names(v, 'state', a.key) : v;
        }
        case 'field': {
          const v = fieldValue(a.field);
          return a.names ? names(v, 'fields', a.field) : v;
        }
        case 'tag':
          return holdsTag(itemTags, a.spelled);
        case 'has': {
          const v = read(a.of);
          return !(v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length));
        }
      }
    };
    const out: Record<string, unknown> = {};
    for (const arg of parsed.args) {
      const a = blockArgument(arg, isField);
      const v = a ? read(a) : undefined;
      out[arg] = v === undefined || v === null ? '' : v;
    }
    return out;
  };

  const contentBlock = (item: BlockItem, copy?: BlockCopy, typeDef?: BlockType) => {
    const qid = item.id.includes(':') || !item.pack ? item.id : `${item.pack}:${item.id}`;
    const typeId = item.type.includes(':') || !item.pack ? item.type : `${item.pack}:${item.type}`;
    const ownRef = blockKey(qid);
    const typeRef = item.type === 'template' ? undefined : typeBlockKey(typeId);
    const found =
      (ownRef.pack ? findPack(ownRef.pack, ownRef.key) : undefined) ??
      (typeRef?.pack ? findPack(typeRef.pack, typeRef.key) : undefined);
    if (!found) return undefined;
    const decl = typeDef ?? options.contentTypes?.[typeId];
    const args = blockArgs(found.message, item, qid, typeId, copy, decl);
    const out = args && format(found, args, true)?.trim();
    return out || undefined;
  };

  /**
   * An item's description or named text (`key` under the item), with a block's arguments. One
   * that doesn't format shows as written.
   */
  function itemText(
    item: BlockItem,
    key: string,
    copy: BlockCopy | undefined,
    typeDef: BlockType | undefined,
    nested = false,
  ): string | undefined {
    const qid = item.id.includes(':') || !item.pack ? item.id : `${item.pack}:${item.id}`;
    const typeId = item.type.includes(':') || !item.pack ? item.type : `${item.pack}:${item.type}`;
    const ref = contentKey(qid, key);
    const found = ref.pack ? findPack(ref.pack, ref.key) : undefined;
    if (!found) return undefined;
    const decl = typeDef ?? options.contentTypes?.[typeId];
    const args = blockArgs(found.message, item, qid, typeId, copy, decl, nested);
    return format(found, args ?? {});
  }

  const valueNames = (v: unknown, fieldPack: string): unknown =>
    Array.isArray(v)
      ? v.map((x) => valueNames(x, fieldPack))
      : typeof v === 'string' && v !== ''
        ? setMember(v, fieldPack)
        : v;

  const numberText = (n: number) => new Intl.NumberFormat(locale).format(n);
  const formatted = (n: number, style: unknown): string => {
    if (style === 'signed') return n > 0 ? `+${numberText(n)}` : numberText(n);
    if (style === 'percent') return `${numberText(n)}%`;
    if (style === 'fraction') {
      const whole = Math.trunc(n);
      const rest = Math.abs(n - whole);
      if (rest < 1e-9) return numberText(whole);
      for (const d of [2, 3, 4, 5, 6, 8, 10, 12, 16]) {
        const num = Math.round(rest * d);
        if (Math.abs(rest * d - num) < 1e-6)
          return whole === 0
            ? `${n < 0 ? '-' : ''}${num}/${d}`
            : `${numberText(whole)} ${num}/${d}`;
      }
    }
    return numberText(n);
  };

  const headline: Text['headline'] = (sheet, character, opts = {}) => {
    // The packs in the character's order, homebrew last; without a character, the packs whose
    // fields the sheet has.
    const sequence = character?.packs
      ? [...character.packs.map((p) => p.id), ...(character.homebrew ? ['homebrew'] : [])]
      : [...new Set(Object.keys(sheet.values).map((id) => split(id)[0]))];
    const pack = sequence.findLast((p) => findPack(p, 'headline') !== undefined);
    if (pack === undefined) return undefined;
    const found = findPack(pack, 'headline')!;
    const parsed = messageArguments(found.message);
    if (!parsed.ok) return undefined;
    const rank = (qid: string) => {
      const p = split(qid)[0];
      return p === pack ? -1 : sequence.includes(p) ? sequence.indexOf(p) : sequence.length;
    };
    const nearest = (ids: string[]) => ids.toSorted((a, b) => rank(a) - rank(b))[0];

    const fieldIds = Object.keys(sheet.values);
    const fieldOf = (spelled: string) =>
      nearest(fieldIds.filter((id) => spellTag(split(id)[1]) === spelled));
    const items = options.content ?? {};
    const typeIds = options.contentTypes
      ? Object.keys(options.contentTypes)
      : [...new Set(Object.values(items).flatMap((i) => (i.type ? [i.type] : [])))];
    const typeOf = (name: string) => nearest(typeIds.filter((id) => split(id)[1] === name));
    const copies = new Map(
      [...(character?.features ?? []), ...(character?.inventory ?? [])].map((c) => [c.id, c]),
    );
    const separator = findPack(pack, 'headline.separator');
    const join = (list: readonly string[]) =>
      separator
        ? list.join(format(separator) ?? separator.message)
        : new Intl.ListFormat(found.language, { type: 'unit' }).format(list);

    const members = (name: string) => {
      const qid = typeOf(name);
      return (sheet.activations ?? []).filter((a) => {
        const t = items[a.item]?.type;
        return a.scope !== 'applied' && qid !== undefined && t === qid;
      });
    };
    const memberName = (a: { item: string; entry?: string; via: string }) => {
      const copy = a.via === 'copy' && a.entry !== undefined ? copies.get(a.entry) : undefined;
      return copy?.templates?.length
        ? text.copy({ item: a.item, templates: copy.templates })
        : content(a.item);
    };
    /** By its own `<id>.headline`, else its type's, with a block's arguments; else its name. */
    const memberLine = (a: { item: string; entry?: string; via: string }) => {
      const item = items[a.item];
      const typeId = item?.type;
      const ownRef = contentKey(a.item, 'headline');
      const piece =
        (ownRef.pack ? findPack(ownRef.pack, ownRef.key) : undefined) ??
        (typeId ? findPack(split(typeId)[0], `types.${split(typeId)[1]}.headline`) : undefined);
      if (!item || !typeId || !piece) return memberName(a);
      const own = a.via === 'copy' && a.entry !== undefined ? copies.get(a.entry) : undefined;
      // Picked or granted content: its own computed values, by its index in `activations`.
      const index = (sheet.activations ?? []).indexOf(a as never);
      const values = own
        ? undefined
        : sheet.activationValues?.find((v) => v.activation === index)?.values;
      const copy: BlockCopy | undefined = own
        ? {
            ...(own.templates ? { templates: own.templates } : {}),
            ...(own.fields ? { fields: own.fields } : {}),
            ...(own.state ? { state: own.state } : {}),
            ...(sheet.copies?.[own.id] ? { computed: sheet.copies[own.id] } : {}),
          }
        : values && { computed: values };
      const blockItem: BlockItem = {
        id: a.item,
        type: typeId,
        ...(item.fields ? { fields: item.fields } : {}),
        ...(item.tags ? { tags: item.tags } : {}),
      };
      const args = blockArgs(
        piece.message,
        blockItem,
        a.item,
        typeId,
        copy,
        options.contentTypes?.[typeId],
      );
      return (args && format(piece, args, true)?.trim()) || memberName(a);
    };
    const shown = (v: unknown, qid: string): unknown => {
      if (Array.isArray(v)) return v.map((x) => shown(x, qid));
      if (typeof v !== 'number') return valueNames(v, split(qid)[0]);
      const hint = options.display?.fields?.[qid];
      const out = formatted(v, hint?.format);
      const unit = hint?.unit
        ? lookup({ pack: hint.pack ?? split(qid)[0], key: `units.${hint.unit}.short` })
        : undefined;
      return unit ? `${out} ${unit}` : out;
    };

    const scope = {
      field: (s: string) => !!fieldOf(s),
      type: (n: string) => !!typeOf(n),
      link: () => true,
    };
    const read = (a: HeadlineArgument): unknown => {
      switch (a.kind) {
        case 'field': {
          const qid = fieldOf(a.spelled)!;
          const v = sheet.values[qid]?.value;
          return a.as === 'name'
            ? valueNames(v, split(qid)[0])
            : a.as === 'text'
              ? shown(v, qid)
              : v;
        }
        case 'type': {
          const list = members(a.type);
          if (a.as === 'count') return list.length;
          return list.map(a.as === 'each' ? memberLine : memberName);
        }
        case 'link': {
          const names = opts.links ?? {};
          const key = Object.keys(names).find((k) => k === a.slot || split(k)[1] === a.slot);
          return key === undefined ? undefined : names[key];
        }
        case 'has': {
          const v = read(a.of);
          return !(v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length));
        }
      }
    };
    const args: Record<string, unknown> = {};
    for (const arg of parsed.args) {
      const a = headlineArgument(arg, scope);
      const v = a ? read(a) : undefined;
      args[arg] = v === undefined || v === null ? '' : Array.isArray(v) ? join(v.map(String)) : v;
    }
    const out = format(found, args, true)?.replace(/\s+/g, ' ').trim();
    return out || undefined;
  };

  const named = (data: Args = {}): Args =>
    Object.fromEntries(
      Object.entries(data).map(([k, v]) => {
        if (typeof v !== 'string' || !v.includes(':')) return [k, v];
        return [k, lookup(contentKey(v)) ?? lookup(fieldKey(v)) ?? lookup(typeKey(v)) ?? v];
      }),
    );

  // A parameter error names the parameter by its label in the action's text.
  const paramLabel = (data: Args): Args => {
    const owner = data.action;
    const by = data.addedBy;
    if (typeof owner !== 'string') return {};
    const out: Record<string, unknown> = {};
    for (const k of ['param', 'target'] as const) {
      const name = data[k];
      if (typeof name === 'string' && !name.includes(':'))
        out[k] =
          lookup(typeof by === 'string' ? addedParamKey(by, name) : paramKey(owner, name)) ?? name;
    }
    return out;
  };

  // An enum's values, each by its name (a parameter's, a field's or a situational choice's),
  // joined as alternatives.
  const enumNames = (data: Args): Args => {
    const values = data.values;
    const target = data.target;
    if (!Array.isArray(values) || typeof target !== 'string') return {};
    const owner = data.action;
    const name = (v: string): string =>
      (typeof owner === 'string' && !target.includes(':')
        ? enumValue(
            typeof data.addedBy === 'string'
              ? addedParamValueKey(data.addedBy, target, v)
              : paramValueKey(owner, target, v),
            v,
          )
        : target.includes(':')
          ? (enumValue(fieldValueKey(target, v), v) ?? lookup(situationalValueKey(target, v)))
          : undefined) ?? v;
    const list = new Intl.ListFormat(locale, { type: 'disjunction' });
    return { values: list.format(values.map((v) => name(String(v)))) };
  };

  // The spec's text for a code, by the variant its data picks; text that misses an argument is
  // unworded, never the raw template.
  const standard = (
    error: EngineError | RulesIssue,
    first: 'errors' | 'issues',
    second: 'errors' | 'issues',
  ): string => {
    const data: Args = error.data ?? {};
    const args = { ...named(data), ...paramLabel(data), ...enumNames(data) };
    const keys = [
      ...variants(error.code, data).map((v) => `errors.${error.code}.${v}`),
      `${first}.${error.code}`,
      `${second}.${error.code}`,
    ];
    for (const key of keys) {
      const found = findSpec(key);
      if (!found) continue;
      const out = format(found, args, true);
      if (out !== undefined) return out;
    }
    return unworded(error);
  };

  const text: Text = {
    languages,
    message,
    specMessage,
    lookup,
    pack: (id) => lookup(packKey(id)) ?? id,
    content,
    copy(copy) {
      if (copy.name?.trim()) return copy.name;
      let name = content(copy.item);
      for (const template of copy.templates ?? []) name = content(template, { base: name });
      return name;
    },
    field,
    fieldValue: (id, v) => enumValue(fieldValueKey(id, v), v) ?? v,
    param: (actionId, param) => lookup(paramKey(actionId, param)) ?? param,
    paramDescription: (actionId, param) => lookup(paramKey(actionId, param, 'description')),
    paramValue: (actionId, param, v) => enumValue(paramValueKey(actionId, param, v), v) ?? v,
    addedParam: (by, param) => lookup(addedParamKey(by, param)) ?? param,
    addedParamDescription: (by, param) => lookup(addedParamKey(by, param, 'description')),
    addedParamValue: (by, param, v) => enumValue(addedParamValueKey(by, param, v), v) ?? v,
    state(item, key, typeId = options.content?.[item]?.type) {
      const own = lookup(contentKey(item, `state.${key}.name`));
      if (own !== undefined || typeId === undefined) return own ?? key;
      const [pack, local] = split(typeId);
      return lookup({ pack, key: `types.${local}.state.${key}.name` }) ?? key;
    },
    stateValue: (item, key, v, typeId = options.content?.[item]?.type) =>
      enumValue(stateValueKey(item, key, v), v) ??
      (typeId ? enumValue(valueKey(typeId, key, v, 'state'), v) : undefined) ??
      v,
    situational: (id) => lookup(situationalKey(id)) ?? id,
    situationalValue: (id, v) => lookup(situationalValueKey(id, v)) ?? v,
    type,
    typeField: (typeId, name) => lookup(typeFieldKey(typeId, name)) ?? name,
    typeFieldDescription: (typeId, name) => lookup(typeFieldKey(typeId, name, 'description')),
    templateField: (id) => lookup(templateFieldKey(id)) ?? split(id)[1],
    templateFieldDescription: (id) => lookup(templateFieldKey(id, 'description')),
    tag,
    setMember,
    action,
    choicePrompt(choice) {
      const ref = choicePromptKey(choice);
      return lookup(ref, choice.slot ? { slot: choice.slot.number } : {}) ?? choice.id;
    },
    stepPrompt: (need) => lookup(stepKey(need)) ?? action(need.action),
    stepName: (need) => lookup(stepKey(need, 'name')) ?? action(need.action),
    option(id, context = {}) {
      const option = String(id);
      if (option === '#done')
        return (context.choice ? lookup(donePendingKey) : undefined) ?? lookup(doneKey) ?? option;
      if (option.includes('#'))
        return lookup(addedOptionKey(option)) ?? lookupTypeOption(option) ?? option;
      const copy = context.copies?.[option];
      if (copy) return text.copy(copy);
      const isContent = context.isContent ?? ((x: string) => x.includes(':'));
      if (isContent(option)) return content(option);
      if (context.choice) {
        const { owner, slot, id: choiceId } = context.choice;
        const ref = inlineOptionKey(context.choice, id);
        // An option a dependent pack added is named by that pack, under the choice's own key.
        const origin = options.optionOrigins?.[`${owner}/${slot?.choice ?? choiceId}`]?.[option];
        return (
          lookup(ref) ??
          (origin === undefined ? undefined : message(origin, ref.key)) ??
          setMember(option, origin ?? split(owner)[0])
        );
      }
      if (context.action) {
        const written = writtenOptionKey(context.action, option);
        return (
          (context.content ? lookup(contentOptionKey(context.content, option)) : undefined) ??
          lookup(written) ??
          familyValue(written.key, option) ??
          setMember(option, split(context.action)[0])
        );
      }
      return option;
    },
    optionDescription(choice, id) {
      const ref = inlineOptionKey(choice, id, 'description');
      const origin =
        options.optionOrigins?.[`${choice.owner}/${choice.slot?.choice ?? choice.id}`]?.[
          String(id)
        ];
      return (
        (lookup(ref) ?? (origin === undefined ? undefined : message(origin, ref.key)))?.trim() ||
        undefined
      );
    },
    band: (bandSet, band) => lookup(bandKey(bandSet, band)) ?? band,
    rollTargets(summary) {
      const set = summary.bandSet;
      if (!set) return [];
      return (summary.bands ?? []).map(({ band, tests, success }) => {
        const args: Record<string, number> = {};
        (tests ?? []).forEach((t, i) => {
          if (i === 0) args.value = t.value;
          args[`value${i + 1}`] = t.value;
        });
        // A band that compares nothing (`tests: []`: it holds regardless of the roll) has no
        // condition text; one whose condition isn't plain comparisons (no `tests`) keeps the pack's,
        // unless that text needs a test's value.
        const ref = bandKey(set, band, 'condition');
        const own =
          tests !== undefined && tests.length === 0
            ? undefined
            : format(
                ref.pack === null ? findSpec(ref.key) : findPack(ref.pack, ref.key),
                args,
                true,
              );
        const parts = (tests ?? []).map(
          (t) => specMessage(`compare.${t.compare}`, { value: t.value }) ?? '',
        );
        const condition =
          own ??
          (parts.length > 0
            ? new Intl.ListFormat(locale, { type: 'conjunction' }).format(parts)
            : undefined);
        return {
          band,
          name: lookup(bandKey(set, band)) ?? band,
          ...(success ? { success } : {}),
          ...(condition === undefined ? {} : { condition }),
        };
      });
    },
    dice: (items, repeat) => diceText(items, specMessage, repeat),
    roll: (items, repeat) => diceText(items, specMessage, repeat, numberText),
    rollPart(item) {
      if (item.kind === 'dice') return diceText([item], specMessage);
      const n = item.value ?? 0;
      const size = numberText(Math.abs(n));
      const signed =
        specMessage(n < 0 ? 'dice.part.minus' : 'dice.part.plus', { value: size }) ??
        `${n < 0 ? '-' : '+'}${size}`;
      const { id } = item.source;
      if (item.source.type !== 'bandSet' || id === undefined || !item.tallies?.length)
        return signed;
      const [pack] = split(id);
      const tallies = new Intl.ListFormat(locale, { type: 'conjunction' }).format(
        item.tallies.map(
          (name) =>
            lookup({ pack, key: `tallies.${name}.part` }) ??
            lookup({ pack, key: `tallies.${name}.name` }) ??
            name,
        ),
      );
      return (
        specMessage('dice.part.tallies', { value: signed, tallies }) ?? `${signed} (${tallies})`
      );
    },
    value,
    contentBlock,
    headline,
    contentCard(item, copy, typeDef) {
      const block = contentBlock(item, copy, typeDef);
      const description = itemText(item, 'description', copy, typeDef)?.trim() || undefined;
      return block && description ? `${block}\n\n${description}` : (block ?? description);
    },
    contentText: (item, copy, typeDef, name) =>
      itemText(item, name === undefined ? 'description' : `texts.${name}`, copy, typeDef),
    issue(issue) {
      const data = { ...issue.data };
      const own = issueKey(issue);
      if (own) {
        // A copy limit's text takes `max` and `count`; an item's limit is `perItem`.
        const args = issue.code === 'too-many-copies' ? { ...data, max: data.limit } : data;
        const owner =
          issue.code === 'prerequisite-not-met' && 'id' in issue && issue.id
            ? prerequisiteOwner(issue.id)
            : undefined;
        // An inline option a dependent pack added keeps its text in that pack.
        const origin = owner?.choice
          ? options.optionOrigins?.[owner.choice.key]?.[owner.choice.option]
          : undefined;
        const found =
          own.pack === null
            ? undefined
            : (format(findPack(own.pack, own.key), args, true) ??
              (origin === undefined ? undefined : format(findPack(origin, own.key), args, true)));
        if (found !== undefined && owner) {
          const nameKey = `${owner.root}.name`;
          const name = owner.inline
            ? (message(owner.pack, nameKey) ??
              (origin === undefined ? undefined : message(origin, nameKey)) ??
              owner.root)
            : content(`${owner.pack}:${owner.root}`);
          return (
            format(
              findSpec('issues.prerequisite-not-met.owner'),
              { owner: name, requirement: found },
              true,
            ) ?? found
          );
        }
        if (found !== undefined) return found;
      }
      if (issue.code === 'too-many-copies' && data.item !== undefined) {
        const found = format(findSpec('issues.too-many-copies.item'), named(data), true);
        if (found !== undefined) return found;
      }
      if (
        (issue.code === 'too-many-picks' || issue.code === 'choice-not-applicable') &&
        'id' in issue &&
        issue.id
      ) {
        // A slot's prompt is formatted with its number; a prompt missing an argument is skipped.
        const prompt = (k: MessageRef & { slot?: number }) =>
          format(findPack(k.pack ?? '', k.key), k.slot === undefined ? {} : { slot: k.slot }, true);
        const choice = issueChoicePromptKeys(issue.id)
          .map(prompt)
          .find((m) => m !== undefined);
        const found =
          choice === undefined
            ? undefined
            : format(findSpec(`issues.${issue.code}.choice`), { ...data, choice }, true);
        if (found !== undefined) return found;
      }
      return standard(issue, 'issues', 'errors');
    },
    error: (error) => standard(error, 'errors', 'issues'),
  };
  return text;
}

/** The variants of a code's standard text its data picks, most specific first. */
function variants(code: string, data: Args): string[] {
  if (code === 'out-of-range') {
    const min = data.min !== undefined;
    const max = data.max !== undefined;
    if (min && max) return data.min === data.max ? ['exact'] : [];
    return min === max ? [] : [min ? 'min' : 'max'];
  }
  if (code === 'wrong-type' && Array.isArray(data.values)) return ['values'];
  if (code === 'safety-limit-exceeded' && typeof data.limit === 'string') return [data.limit];
  if (code === 'invalid-option')
    return (['param', 'field', 'target'] as const).filter((k) => typeof data[k] === 'string');
  if (code === 'invalid-added-param' && typeof data.reason === 'string') return [data.reason];
  return [];
}

function icuArgs(args: Args, language: string): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(args)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (Array.isArray(v))
      out[k] = new Intl.ListFormat(language, { type: 'unit' }).format(v.map(String));
  }
  return out;
}
