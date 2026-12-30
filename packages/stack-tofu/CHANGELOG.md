# @mark1russell7/stack-tofu

## 0.2.26

### Patch Changes

- f66a600: `parseTofu` and `parsePlan` come from `recordReader` of `@mark1russell7/system-stack/schema`. `firstResources` uses `firstRecords` of the core, and `anthropicLayer` uses `definedFields`. The results and the texts of the faults are the same.
- Updated dependencies [f66a600]
  - @mark1russell7/system-stack@0.1.28

## 0.2.25

### Patch Changes

- 865cfcc: `checkReach`, `checkTofu` and `caseShortfall` read the needs of a stack one time, from `needsIndex`. Before, each part, resource or draw read the needs of all the parts again. The draws of one supply also share the curves of the stop in `caseShortfall` and `caseOutlook`. The results are the same.
- Updated dependencies [865cfcc]
  - @mark1russell7/system-stack@0.1.27

## 0.2.24

### Patch Changes

- f882c89: The range of each package of this repository in `dependencies` is a caret range (`^`), and not one exact version. An app that installs two packages of this repository can then get one copy of a shared package.

## 0.2.23

### Patch Changes

- Updated dependencies [ed95523]
  - @mark1russell7/system-stack@0.1.26

## 0.2.22

### Patch Changes

- 776c58c: The package comes from a build with newer versions of the build tools. Its API does not change.
- Updated dependencies [776c58c]
  - @mark1russell7/system-stack@0.1.25

## 0.2.21

### Patch Changes

- c6ff0e9: The new entry `/tailnet` gives the policy of a Tailscale network from the records of a stack: tags, grants and policy tests. `tailnetPolicy` gives no policy when it opens an access that a record refuses.

## 0.2.20

### Patch Changes

- 67cd283: The new entry `/anthropic` gives the resources of the provider `anthropics/anthropic` from access records: workspaces, spend limits, service accounts, issuers, memberships and federation rules. A record with an id imports an object that exists. `anthropicLayer` gives no resource when a rule is too wide or a name has no record.
- Updated dependencies [8a522ae]
  - @mark1russell7/system-stack@0.1.24
