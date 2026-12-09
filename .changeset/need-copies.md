---
'@opencharacter/spec': patch
'@opencharacter/engine': patch
---

A paused choice step over copies, and its random draw, carries `needs.copies`: each offered instance ID mapped to `{ item, templates?, name? }` from the sheet the step offers from. A copy an earlier step of the same run added is offered but isn't in the paused `state`'s character, so apps name copies from the need instead (#301). Spec: the schema, docs and conformance cases say so.
