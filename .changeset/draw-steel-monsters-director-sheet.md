---
'@opencharacter/draw-steel-monsters': patch
---

The Director's sheet shows only its own groups (#299): its item sets `sheet.creature` false, so none of a creature's groups show. The `director` group adds the combat state, a `director-combat` group holds the actions that run the encounter, and the Director's item shows in a `director-sheet` group, in the background. The Malice actions group shows on a creature's or the Director's sheet, not a party's, and a party sheet with this pack takes the "Party, 4 hero tokens" headline.
