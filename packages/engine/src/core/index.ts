import type { CharacterDoc } from './pack-types.ts';
import type { Ruleset } from './ruleset.ts';
import { display, type ShownGroup } from './display.ts';
import { observes, offers, type ListedFollowUp } from './follow-ups.ts';
import { withHomebrew } from './homebrew.ts';
import {
  type Appliers,
  type Links,
  type ListedActivation,
  type ListedAura,
  type ListedChoice,
  Sheet,
  type TemplatedItem,
} from './sheet.ts';

export type {
  ActionAnswer,
  ActionInput,
  ActionResult,
  DiceFunction,
  LogEntry,
  Need,
  NeedCopy,
  Policy,
  RollItem,
} from './actions.ts';
export { continueAction, diceFrom, randomDice, startAction } from './actions.ts';
export type { Adjustment, ApplyResult, Change } from './changes.ts';
export type { ContentMember, ShownGroup } from './display.ts';
export type { ListedFollowUp, StoredFollowUp } from './follow-ups.ts';
export type {
  CheckReleaseResult,
  ReleaseDependencies,
  ShapeChange,
  UpgradeReport,
  UpgradeResult,
} from './upgrade.ts';
export { checkRelease, upgrade } from './upgrade.ts';
export { applyChanges } from './changes.ts';
export type {
  ActionDescription,
  DescribeActionResult,
  DescribedParam,
  DescribedRole,
} from './describe.ts';
export { describeAction } from './describe.ts';
export type { CreateExportOptions, CreateExportResult, ReadExportResult } from './export.ts';
export { createExport, readExport, releaseIntegrity } from './export.ts';
export type { HomebrewResult } from './homebrew.ts';
export { withHomebrew } from './homebrew.ts';
export type { EngineError, LoadResult, LoadRulesetOptions } from './load.ts';
export { loadRuleset } from './load.ts';
export type { ListOptionsResult, OptionResult } from './options.ts';
export { listOptions } from './options.ts';
export type * from './pack-types.ts';
export type { PackRelease, PackSource } from './release.ts';
export { buildRelease } from './release.ts';
export type { Ruleset } from './ruleset.ts';
export { resolveId } from './ruleset.ts';
export type {
  Appliers,
  ChoicePath,
  CompetingOptions,
  CopyLimitStatus,
  Links,
  ListedActivation,
  ListedAura,
  ListedChoice,
  RulesIssue,
  Source,
  StandardCopy,
  TemplatedItem,
  View,
} from './sheet.ts';
export type { CharacterFile, ExportFile, ExportPack, FieldValue } from '@opencharacter/spec';

/**
 * computeSheet: every value with its breakdown and whether it is shown, display groups, effects,
 * actions, pending choices, offers, issues.
 * `competing` lists the app's picked competing-option IDs; each group applies the first of its
 * options that is listed, else its recommendation. `links` are the views of the characters
 * filling the link slots; `appliers` those of the characters whose auras the character is in.
 */
export function computeSheet(
  ruleset: Ruleset,
  character: CharacterDoc,
  competing: readonly string[] = [],
  links: Links = {},
  appliers: Appliers = [],
) {
  const layered = withHomebrew(ruleset, character);
  if (!layered.ok) {
    return {
      values: {} as ReturnType<Sheet['values']>,
      copies: {},
      activationValues: [] as ReturnType<Sheet['activationValues']>,
      copyNames: {} as Record<string, string>,
      templated: [] as TemplatedItem[],
      standardCopies: [] as Sheet['standard'],
      activations: [] as ListedActivation[],
      choices: [] as ListedChoice[],
      groups: [] as ShownGroup[],
      copyLimits: [] as ReturnType<Sheet['copyLimits']>,
      effects: [],
      actions: [],
      situational: [],
      pending: [],
      offers: [] as ListedFollowUp[],
      auras: [] as ListedAura[],
      competing: [],
      issues: [],
      errors: layered.errors,
    };
  }
  const sheet = new Sheet(layered.ruleset, character, competing, links, undefined, appliers);
  const values = sheet.values();
  // Computed values on copies and content come after every field.
  const copies = sheet.copies();
  const activationValues = sheet.activationValues();
  const { pending } = sheet.pending();
  const actions = sheet.actionList();
  const shown = display(sheet, actions);
  for (const [qid, value] of Object.entries(values)) value.shown = shown.fields[qid] ?? true;
  const activations = sheet.activationList();
  activations.forEach((a, i) => {
    const hidden = shown.hiddenState[i];
    if (hidden) a.hiddenState = hidden;
  });
  return {
    values,
    copies,
    activationValues,
    copyNames: sheet.copyNames(),
    templated: sheet.templated(),
    standardCopies: sheet.standard,
    activations,
    choices: sheet.choiceList(),
    groups: shown.groups,
    copyLimits: sheet.copyLimits(),
    effects: sheet.activeEffects(),
    actions: actions.map((a) => a.listed),
    situational: sheet.situational(),
    pending,
    offers: offers(layered.ruleset, sheet),
    auras: sheet.auras(),
    ...observed(layered.ruleset, sheet),
    competing: sheet.competing,
    issues: sheet.issues(),
    errors: sheet.errors,
  };
}

/** `observes`, only when the character's follow-ups react to other characters. */
function observed(ruleset: Ruleset, sheet: Sheet): { observes?: string[] } {
  const fields = observes(ruleset, sheet);
  return fields.length > 0 ? { observes: fields } : {};
}
