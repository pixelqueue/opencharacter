---
'@opencharacter/engine': patch
'@opencharacter/spec': patch
---

A roll's parts add up to its total (#300). When a band set's `total` changes a roll's total (Draw Steel's +2 for an edge), the log entry ends with one more flat item carrying the difference, sourced `{ type: bandSet, id }` with `tallies`, the roll tallies that `total` reads whose value isn't 0 (`[edges]`). The step result's `items` are unchanged. Spec: the source type `bandSet` and the roll item's `tallies` in the schemas, the docs on how a log entry's items, `bounds`, `bounded` and `total` relate, the optional `tallies.<name>.part` text, the standard `dice.part.*` text, and conformance cases for an edge, a bane and no change.
