# @mark1russell7/system-stack

## 0.1.28

### Patch Changes

- f66a600: New: `recordReader` of the entry `/schema` makes the reader of a record from its name, the field of its result and its schema. New in the root entry: `firstRecords` gives the first record of each key, and `definedFields` gives a record without its undefined fields. `parseStack`, `parseKnown` and `parseReach` use the reader, and their results and texts are the same.

## 0.1.27

### Patch Changes

- 865cfcc: `checkReach`, `checkTofu` and `caseShortfall` read the needs of a stack one time, from `needsIndex`. Before, each part, resource or draw read the needs of all the parts again. The draws of one supply also share the curves of the stop in `caseShortfall` and `caseOutlook`. The results are the same.

## 0.1.26

### Patch Changes

- ed95523: `needsIndex` of system-stack gives one index of the needs for each stack object. `stack-setup` reads it for the order of the profiles, the gate, the check of a vote and the WinGet file. Thus the setup files of all the hosts read the needs of each part one time. The files do not change.

## 0.1.25

### Patch Changes

- 776c58c: The package comes from a build with newer versions of the build tools. Its API does not change.

## 0.1.24

### Patch Changes

- 8a522ae: One catalog of the layers of a network. The entry `/catalog` has `NETWORK_LAYERS`: the link, the Wi-Fi, the addresses, the routes, the path, the DNS, TCP, TLS and HTTP, each with the kinds of the parts that a fault can be in. The ids are the layers of the facts and the faults of `@mark1russell7/netdiag`. `layerParts(stack, part, layer)` gives the parts of a stack that a fault of a layer can be in.
  
  PATCH: two new exports before 1.0.0. No export changes.
