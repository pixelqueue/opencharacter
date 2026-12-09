---
'@opencharacter/draw-steel-heroes': patch
---

Leftovers on sheets that aren't heroes (#304):

- The characteristic `test` action is available on a creature's sheet only (`sheet.creature`), so a party sheet and a Director sheet, which have no characteristics, no longer offer it.
- The build rows behind a hero's numbers (`stamina.base`, `stamina.perLevel`, `stamina.bonus`, `size.base` and `speed.base`) show on a hero's sheet only (`sheet.hero`), like the starting characteristics. A monster's stat block sets them, so its sheet shows its Stamina, size and speed alone.
