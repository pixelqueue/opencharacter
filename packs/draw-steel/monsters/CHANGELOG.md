# @opencharacter/draw-steel-monsters

## 0.1.1

### Patch Changes

- 0c3b88e: The Director's sheet shows only its own groups (#299): its item sets `sheet.creature` false, so none of a creature's groups show. The `director` group adds the combat state, a `director-combat` group holds the actions that run the encounter, and the Director's item shows in a `director-sheet` group, in the background. The Malice actions group shows on a creature's or the Director's sheet, not a party's, and a party sheet with this pack takes the "Party, 4 hero tokens" headline.
- 1aa5ab4: `either-test` is available on a creature's sheet only, so the Director's sheet and a party sheet no longer offer it (#304).
- f754196: Add the `draw-steel-monsters` pack (Draw Steel: Monsters, published under the DRAW STEEL Creator License, an add-on to `draw-steel-heroes`) to the bundle.

  The spec's conformance suite gains `draw-steel-monster-*` cases for the pack's patterns: edges against a creature, composite effects, the target's view, next-turn durations, per-tier and per-use damage types, forced movement without a roll, Malice features as abilities and either-or tests.
