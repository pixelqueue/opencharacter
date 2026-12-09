---
'@opencharacter/draw-steel-heroes': patch
---

Sheets that aren't creatures show only their own groups (#296, #299), and the build-your-own culture has its own name (#297):

- `sheet.creature` is new: true for a creature, false on a sheet whose item says so (the party's, the Director's in draw-steel-monsters). A creature's groups (summary, characteristics, Stamina, movement, defenses, conditions, effects, abilities and their actions, combat, tests, treasures) show with it. Such a sheet is never winded or dead, uses no abilities and takes no respite.
- A party sheet shows a `party` group with the hero tokens, a `party-actions` group (Start a session, Award hero tokens, tagged `party`) and the party item in a `party-sheet` group, in the background.
- The headline of a party sheet reads "Party, 4 hero tokens".
- Surges, Victories and the starting characteristics (`characteristics.*.base`) show on a hero's sheet only.
- `start-combat`, `start-round` and `end-combat` are tagged `encounter`, and `combat.active` and `combat.round` are tagged `combat`, so a sheet that runs the encounter without being a creature can show them.
- `cultures.culture` is named "Custom culture", so the culture group no longer reads "Culture: Culture".
- The Specialist and Area of Expertise perks' skill picks say `activate: false`, like every other skill pick in the pack.
