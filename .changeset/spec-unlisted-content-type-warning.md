---
'@opencharacter/spec': patch
---

Display hints: in a pack that sees content groups, `pnpm validate` warns about a content type a character can hold that no content group lists, so its items would show in "Other". A type only looked up (a step's options, an item field's IDs, a pick with `activate: false`) needs no group (#295).
