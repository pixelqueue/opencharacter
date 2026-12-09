# Showing text

[Text and translation](text-and-translation.md) explains where text lives and how each key is
built. This page shows the shortcut: `@opencharacter/text`, a small helper that builds the keys
from engine output and formats the messages for you. The engine still returns no text; the
helper is on your app's side, and you can drop it for your own code at any time.

It's a reference helper, not part of the spec: another engine's output works with it too, and a
port needn't have one.

## A text bundle

Build one bundle per player language from the packs' text and the spec's standard text:

```ts
import { createText } from '@opencharacter/text';
import packsEn from '@opencharacter/packs/i18n/en';
import specEn from '@opencharacter/spec/i18n/en';

const text = createText({
  languages: ['en'], // lookup order, the player's language first: ['de', 'en']
  packs: { en: packsEn }, // by language, then pack ID
  spec: { en: specEn },
  contentTypes: ruleset.contentTypes, // optional: field defaults for content cards
  content: ruleset.content, // optional: content types for headlines, type actions and state
  display: ruleset.rules.display, // optional: field formats for headlines
  enumOrigins: ruleset.enumOrigins, // optional: names for values add-on packs add to enums
  optionOrigins: ruleset.optionOrigins, // optional: names for options add-ons add to choices
  familyOrigins: ruleset.familyOrigins, // optional: names for keys add-ons add to families
  scopes: ruleset.packs, // optional: where a tag an add-on uses but doesn't name is named first
});
```

- `packs` is keyed by language, then pack ID, the shape of
  `@opencharacter/packs/i18n/<lang>`. A single pack's text goes in as
  `{ en: { '5e-srd-5.1': srdEn } }`; a character's homebrew text under the pack ID `homebrew`
  (`character.homebrew.i18n.en`).
- **The origins come from the ruleset** `loadRuleset` returned (`loaded.ruleset.enumOrigins`,
  `.optionOrigins`, `.familyOrigins`), not from `computeSheet`, whose output has none. Without
  them, a value, option or family key an add-on pack adds shows as its ID. A character's own
  homebrew may add some too: for that character, take them from
  `withHomebrew(ruleset, character).ruleset` (`@opencharacter/engine`), the ruleset every call
  works on, and pass the homebrew's text under `homebrew`.
- **Give it `content`** (`ruleset.content`) for an action a content type gives its items: its ID
  is `<item>#<action>` (a Fate stunt's `fate-core:stunts.psychologist#use`), its text is the
  type's (`types.stunt.use.name`), and the bundle finds the type there.
- A key missing in every listed language falls back to any other language the bundle holds for
  that pack, so a pack's default language fills the gaps of a partial translation.
- Messages are formatted with ICU MessageFormat (`intl-messageformat`), in the language they
  were found in.
- A name that's missing comes back as the ID you passed, never as an error, so a gap shows up
  on screen instead of breaking it. `text.message(pack, key)` and `text.specMessage(key)`
  return `undefined` when you want to know.

## Names

```ts
text.content('5e-srd-5.1:armor.shield'); // 'Shield'
text.copy({
  item: '5e-srd-5.1:weapons.longsword',
  templates: ['5e-srd-5.1:magic-items.weapon-plus-one'],
});
// 'Longsword +1'
text.field('5e-srd-5.1:combat.ac'); // 'Armor Class'
text.field('5e-srd-5.1:combat.ac', { short: true }); // 'AC'
text.type('5e-srd-5.1:weapon'); // 'Weapon'
text.tag('5e-srd-5.1:save.int'); // 'Intelligence saving throw'
text.tag('save.int', '5e-srd-5.1'); // the same, for a tag as a set field holds it
// A tag the pack doesn't name (an add-on's item with its core's tag) is named by the pack that
// does: its dependencies first (`scopes`), then any other pack.
text.setMember('skill.arcana', '5e-srd-5.1'); // 'Arcana': content, else field, else tag, else the ID
text.action('5e-srd-5.1:features.fighter.second-wind#second-wind'); // 'Second Wind'
text.band('fitd-scoundrel:action', 'partial'); // 'Partial success'
```

## Content cards

A spell, a weapon or a feat reads best as a card: a header from its mechanics, then its text.
Packs write the header as a **block**, a text template per content type, so you
never lay one out from field names:

```ts
const fireBolt = ruleset.content['5e-srd-5.1:spells.fire-bolt'];
text.contentBlock(fireBolt);
// '**Fire Bolt** — *Evocation cantrip* · 1 action · 120 ft · V, S · Instantaneous'
text.contentCard(fireBolt);
// the block, a blank line, then the description: 'You hurl a mote of fire at a creature …'
text.value('5e-srd-5.1:spell', 'school', 'evocation'); // 'Evocation'
```

- **Show `contentCard`** for an item's card. It is Markdown: the block and the description, or
  whichever the item has; `undefined` when it has neither. `contentBlock` is the header alone,
  `undefined` when the pack has no block for the item.
- **Pass the item as the ruleset holds it** (`ruleset.content[id]`). For a copy on a sheet, also
  pass the copy, `{ templates, tags, fields, state, computed }` (`templates`, `tags` and
  `fields` from computeSheet's `templated` entry for the copy, `computed` from `copies[entry]`),
  so the card names a Longsword +1 and shows its merged fields and the copy's state. A spell
  known that content keeps templates on (a longer range) has a `templated` entry with its
  `activation` (its index in `activations`) instead of `entry`: pass its
  `{ templates, tags, fields }` the same way. The same spell known twice (through two classes) is
  two activations, each listed with its own templates. Picked or granted content with computed
  values (an ability's damage for this hero) passes `computed` from its `activationValues`
  entry.
- **Descriptions and named texts take a block's arguments**, so `{self_damage}` in an ability's
  description prints this hero's damage and `{self_char_name}` names the holder's
  characteristic. `contentCard` fills the description; `contentText(item, copy?, type?, text?)` gives
  the description, or a named text, alone and filled.
- **Give the bundle `contentTypes`** (`ruleset.contentTypes`), or pass the item's type as the
  third argument: a field the item leaves out then reads as its declared default (a Fate stunt's
  `action: any`), as the rules read it.
- **Render the Markdown**, or show it as plain text, as you do descriptions.
- **A field the player names** (a orc-2e Lore of their city) has `name` on its
  computeSheet value: pass it, `text.field(id, { name: sheet.values[id].name })` ("Absalom
  Lore"); without it the text reads "Lore".
- **Templates have cards too**: pass a template as the ruleset holds it (a orc-2e
  rune, `type: 'template'`) and `contentCard` gives its own block ("**Flaming rune** — _Rune 8_
  · Magical, Property rune · 500 gp") and description.
- `text.value(type, field, value)` names an enum value outside a card, for a filter or a
  column. A rules-level field's enum value is `text.fieldValue(field, value)`
  (`fields.<field>.values.<v>.name`: `creature.size`'s `medium` is "Medium"), and an action
  parameter's `text.paramValue(action, param, value)`
  (`<actionKey>.params.<param>.values.<v>.name`).

A copy's **state** is named the same way: `text.state(item, key)` names the key and
`text.stateValue(item, key, value)` an enum value, the item's own text first (a key the item
declares, `<item>.state.<key>…`), else its type's (`types.<type>.state.<key>…`), else a value an
add-on adds (`enumOrigins`). The type comes from the bundle's `content`; pass it as the last
argument without one.

```ts
// The Ravens' cohort (fitd-crew-ravens.yaml): { item: 'fitd-crew:cohorts.gang',
//   state: { gangType: 'skulks', … } }
const gang = 'fitd-crew:cohorts.gang';
`${text.state(gang, 'gangType')}: ${text.stateValue(gang, 'gangType', 'skulks')}`;
// 'Type: Skulks'
text.stateValue(gang, 'gangType', 'skulks', 'fitd-crew:cohort'); // the same, without `content`
```

## Forms: item fields and parameters

A form labels each input with the pack's text, never a humanized ID:

```ts
text.typeField('mork-borg-core:weapon', 'attackDrModifier'); // 'Attack DR modifier'
text.typeFieldDescription('5e-srd-5.1:armor', 'maxDex'); // 'The most Dexterity modifier AC adds.'
text.templateField('5e-srd-5.1:acBonus'); // 'AC bonus', for a custom template's form
text.templateFieldDescription('5e-srd-5.1:acBonus'); // its hint, or undefined
text.param('mork-borg-core:test', 'dr'); // 'Difficulty rating (DR)'
text.paramDescription('mork-borg-core:test', 'dr');
// 'The target to beat. 12 for most rolls; the GM raises or lowers it.'

// A parameter content adds (describeAction's `addedBy`): Hurl Element's damage type.
const hurl = 'draw-steel-heroes:abilities.elementalist.hurl-element';
text.addedParam(hurl, 'element'); // 'Element'
text.addedParamValue(hurl, 'element', 'fire'); // 'Fire'
text.addedParamDescription(hurl, 'element'); // its hint, or undefined
```

- **Every item field has a name** (`types.<type>.fields.<field>.name`); a hint
  (`.description`) is optional, one line, for help text under the input. Missing text falls
  back to the field's ID; a missing hint is `undefined`.
- **A parameter's hint** is `<actionKey>.params.<param>.description`, optional. `action` is
  `needs.action`'s form, so an inline action is `<item>#<action>`. A parameter with an
  explicit `label` key is named by `text.lookup` with that key.
- **A parameter content adds** is named from the content's text
  (`<addedBy>.params.<param>.name`, `.description`, `.values.<v>.name`), so pass describeAction's
  `addedBy`, not the action.

## Situational choices

The toggles computeSheet lists in `situational` (advantage, a Bardic Inspiration die) and the
reactions a change offers ([Changing characters](changing-characters.md#reactions-to-one-change))
are named by their ID:

```ts
text.situational('5e-srd-5.1:advantage'); // 'Advantage'
text.situational('5e-srd-5.1:bardicInspiration'); // 'Bardic Inspiration die'
text.situationalValue('5e-srd-5.1:bardicInspiration', 'd8'); // 'd8'
```

The keys are `situational.<id>.name` and `situational.<id>.values.<v>.name` in the choice's
pack. A choice with its own `label` key is named by `text.lookup`.

## Effects and auras

An applied entry is named by its content: `text.content(entry.source)` ("Bless"). An aura's
entry may have a name of its own, `<source>.auras.<aura>.name` in the source's pack, which no
official pack writes yet. The helper has no method for it: look it up with `text.message`, and
fall back to the source's name:

```ts
const [pack, local] = entry.source.split(/:(.*)/);
text.message(pack, `${local}.auras.${entry.aura}.name`) ?? text.content(entry.source);
// 'Aura of Protection'
```

## Headlines

A character list wants a line under each name: "Level 3 Hill dwarf Wizard", not the pack's name.
Each pack words it as its `headline`, a text template, so your app needs no
code per game:

```ts
const sheet = computeSheet(ruleset, character);
text.headline(sheet, character); // 'Level 3 Hill dwarf Wizard'
text.headline(sheet, character) ?? text.pack(character.packs[0].id); // with a fallback
```

| Pack           | A finished character                                                             | While it's created         |
| -------------- | -------------------------------------------------------------------------------- | -------------------------- |
| 5E SRD 5.1     | "Level 3 Hill dwarf Wizard", "Hill dwarf Wizard 2 / Fighter 1", "Goblin, CR 1/4" | "Dwarf", then "Hill dwarf" |
| 5E SRD 5.2     | "Level 3 Elf Wizard", "Elf Wizard 2 / Fighter 1", "Goblin Warrior, CR 1/4"       | "Elf"                      |
| orc-2e         | "Level 2 Elf Rogue"                                                              | "Elf"                      |
| FitD scoundrel | a table's own playbook: "Bruiser", "Bruiser of the Ravens" with the crew's name  | nothing without a playbook |
| FitD crew      | "Tier 1", or "Tier 1 Shadows" with a table's own crew type                       | "Tier 0"                   |
| Mothership     | "Marine"                                                                         | nothing before a class     |
| Fate Core      | the high concept                                                                 | nothing before one         |
| MÖRK BORG      | "Heretical Priest", "Classless", "Ancient Gore-Hound"                            | nothing before a class     |

- **`undefined` means fall back:** no pack has a headline, or it words nothing yet (a sheet
  with nothing picked). Show the pack's name, or nothing.
- **Pass the character file** for its packs' order (the last pack with a headline words it,
  homebrew last), its copies' templates and state (a class's level).
- **Give the bundle `content` and `display`** (`ruleset.content`, `ruleset.rules.display`):
  without `content` a headline can't find the character's race or class; without `display` a
  number shows as is ("CR 0.25", not "CR 1/4").
- **Linked characters' names are yours:** the format doesn't name characters, so pass the names
  of the characters filling its link slots, by slot ID:
  `text.headline(sheet, ash, { links: { 'fitd-scoundrel:crew': 'the Ravens' } })` is
  "Bruiser of the Ravens".
- It's plain text on one line: no Markdown, spaces collapsed.

## Choices

A choice's prompt comes from its **owner**, never from its path. Pass any entry of
`computeSheet`'s `choices` (or a pause's `needs.choice`):

```ts
const sheet = computeSheet(ruleset, marine);
for (const choice of sheet.choices) console.log(text.choicePrompt(choice));
// 'Choose one Expert skill or two Trained skills'
// 'Choose two Trained skills'   (owner: …classes.marine.choices.bonus-skills.options.trained)
```

A slot of a slotted choice is worded with its number: a wizard's spellbook slots read "Choose
six 1st-level spells for your spellbook", then "Choose two spells for your spellbook (level 2)".

An option is labeled by `text.option(id, context)`, whatever its kind:

| Option ID                                                 | Label from                                                                                                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `#done`                                                   | the spec's `actions.options.done.name` ("Done"); over pending choices (`context.choice`) `actions.options.done.pending.name` ("Skip the rest")         |
| `<content id>#<option>` (added by content)                | `<content>.options.<option>.name` in the content's pack                                                                                                |
| a content ID                                              | the item's name                                                                                                                                        |
| a copy's instance ID (`context.copies`)                   | the copy's name                                                                                                                                        |
| an inline option or value (`context.choice`)              | `<owner>.choices.<choice>.options.<id>.name`, else as a set member (`skill.arcana` is "Arcana")                                                        |
| a written option or value of an action (`context.action`) | for a value, `<content>.options.<id>.name` first (`context.content`, a pause's `needs.content`); `<actionKey>.options.<id>.name`, else as a set member |

```ts
const bonus = sheet.choices[0];
text.option(bonus.picks[0], { choice: bonus }); // 'Two Trained skills'
```

An inline option or value may also have a description, Markdown, such as one paragraph of a
random table: `text.optionDescription(choice, id)` gives
`<owner>.choices.<choice>.options.<id>.description`, or `undefined` when the pack has none.

## A paused action

`describeNeed` words a whole pause in one call:

```ts
import { describeNeed } from '@opencharacter/text';

const result = startAction(ruleset, character, input);
if (result.status === 'paused') {
  const { title, options, fields, dice, targets } = describeNeed(ruleset, text, result.needs);
}
```

A step over copies offers instance IDs. The pause carries each copy in `needs.copies` (its item,
templates and saved name), so `describeNeed` names a copy added earlier in the same run, which
the paused `state` doesn't hold yet: awn-core's "Ready gear (over the Stowed limit)" reads
"Sleeping bag", "Torch". Pass `{ character }` only to name copies a need doesn't carry.

| `needs.kind` | `title`                                                                | Also                                            |
| ------------ | ---------------------------------------------------------------------- | ----------------------------------------------- |
| `choice`     | the asked choice's prompt over pending choices, else the step's prompt | `options`, each `{ id, label }`                 |
| `allocate`   | the step's prompt                                                      | `fields`, each `{ id, label }`                  |
| `dice`       | the roll step's name, else the action's                                | `dice`, `roll`, and `targets` for a banded roll |
| `handoff`    | the name of the action the participant runs                            |                                                 |

For a pause you word yourself, `text.stepPrompt(needs)` gives the step's prompt and
`text.stepName(needs)` its name, each falling back to the action's name.

A FitD action roll with a push, for a scoundrel with Battleborn:

```ts
{
  title: 'How do you pay for pushing yourself?',
  options: [
    { id: 'stress', label: 'Take 2 stress per push' },
    {
      id: 'fitd-scoundrel:special-abilities.battleborn#special-armor',
      label: 'Mark special armor instead of stress (Battleborn: pushing while fighting)',
    },
  ],
  fields: [],
}
```

A Mothership stat check with advantage, paused for dice:

```ts
{
  title: 'Stat check',
  options: [],
  fields: [],
  dice: '2d100, keep lowest',
  targets: [
    // …
    { band: 'success', name: 'Success', condition: 'Roll under 34 (90+ always fails)' },
    // …
  ],
}
```

## Rolls

- **Targets.** `text.rollTargets(summary)` words a roll summary (a dice pause's
  `needs.summary`, a log entry's `summary`): each band the roll can still reach with its name and
  what it needs. The pack's `bands.<set>.<band>.condition` text wins; without it, the spec's
  comparisons are joined ("10 or higher and under 20"). A band that holds whatever the roll has
  no condition unless its pack words one. The success threshold's target has `success: true`:
  `targets.find((t) => t.success)` is "what you need", when the roll has one.
- **Dice.** `text.dice(items)` words a roll's dice items (or `needs.dice`): "4d6, drop lowest",
  "2d20, keep highest - 1d4", "4dF", "5d6, exploding on 6": the dice to throw. Flat items are left
  out, and so is a keep or drop that can't change the roll: one die kept highest is "1d6". The
  words are the spec's `dice.*` text, so they translate like the rest.
- **Whole roll.** `text.roll(items)` words the same items with the flat ones summed after the
  dice, so the player sees what the total adds: a Mothership stat roll is "2d10 + 25", a check
  "1d20 - 1". `describeNeed` gives both, `dice` and `roll`.
- **One part.** `text.rollPart(item)` words one item of a roll with its sign, for showing a
  logged roll part by part: "2d10", "+2", "-1d4". A band set's item (the last of a log entry
  whose band set changed the total) names the tallies behind it, `tallies.<name>.part` (else
  `.name`) in the set's pack: "+2 (edge)" (`dice.part.*`).
- **Rolled twice.** Pass a dice pause's `needs.repeat` too, `text.dice(needs.items,
  needs.repeat)`, for a whole roll made more than once: "2d6, rolled twice, keep the lower
  total" (`dice.repeat`). When only some items are rolled again (`repeat.items`), they are worded
  together in `dice.grouped`: "(2d6, rolled twice, keep the higher total) + 3d6". `describeNeed`
  does it for you.

## Issues and errors

```ts
text.issue(issue); // the pack's own text when it has one, else the spec's
text.error(error); // the spec's text, data filled
```

- `prerequisite-not-met` uses `<owner>.prerequisites.<id>`, a phrase, wrapped by the spec's
  `issues.prerequisite-not-met.owner` with the owner's name: "Terrain Scout requires: Scout
  Dedication". `constraint-failed` uses `constraints.<id>`, and `too-many-copies` the type's
  `types.<type>.copies` ("A character has only one race"), each with the issue's `data` as
  arguments.
- Some codes have text by their data: an `out-of-range` with only a `min` reads `"Maximum HP"
  must be at least 1.` (`errors.out-of-range.min`), one with equal bounds `"Effort" must be
  exactly 1.` (`errors.out-of-range.exact`), a `wrong-type` for an enum names its values, joined
  as alternatives: `"For" must be The scene or The day.` (`errors.wrong-type.values`), an
  `invalid-option` for a parameter names it: `"zzz" is not an option for "Damage type".`
  (`errors.invalid-option.param`), a `too-many-picks` or `choice-not-applicable` issue leads
  with its choice's prompt (`issues.too-many-picks.choice`), and a
  `safety-limit-exceeded` has a sentence per limit (`errors.safety-limit-exceeded.maxOverflowChain`).
- A parameter's error names the parameter by its label, and its values by theirs, from the
  action's text (the error's `action`), or from the content's for an added one (`addedBy`):
  `invalid-param` reads `"Cost" is worked out by the rules, so it cannot be given.` An
  `out-of-range` for a bound content added has `boundBy`, which the text doesn't name; add
  `text.content(error.data.boundBy)` if you want to say why.
- Text whose data is missing an argument is never shown raw. A code with no text, or whose text
  misses an argument, reads as the error's `data.message` when it has one, else `errors.other`
  ("Something went wrong."). Neither shows the code: log the error itself for developers.

```ts
function showError(error: EngineError) {
  console.warn(error.code, error.path ?? '', error.data ?? {}); // for developers
  return text.error(error); // for the player
}
```

- The spec's generic text gets `data` with IDs replaced by names:
  `{ code: 'not-input-field', data: { field: '5e-srd-5.1:combat.ac' } }` reads
  `"Armor Class" is calculated and cannot be set directly.`

## Your own formatter

The key builders are exported as `keys`, each returning `{ pack, key }` (`pack: null` for the
spec's text), if you'd rather format messages yourself:

```ts
import { keys } from '@opencharacter/text';

keys.choicePromptKey(choice); // { pack: 'mothership-1e', key: 'classes.marine.choices.…prompt' }
keys.stepKey({ action: 'mothership-1e:panic-check', step: 'panic/panic' });
// { pack: 'mothership-1e', key: 'actions.panic-check.steps.panic.prompt' }
```

The helper doesn't follow an explicit `prompt` or `label` written in the mechanics (no official
pack has one); if your packs use them, look those keys up with `text.message`.

## Next

- [Changing characters](changing-characters.md).
