---
"@mark1russell7/system-stack": patch
---

New: `recordReader` of the entry `/schema` makes the reader of a record from its name, the field of its result and its schema. New in the root entry: `firstRecords` gives the first record of each key, and `definedFields` gives a record without its undefined fields. `parseStack`, `parseKnown` and `parseReach` use the reader, and their results and texts are the same.
