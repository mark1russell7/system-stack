# @mark1russell7/stack-endurance

## 0.8.49

### Patch Changes

- f66a600: `parseEndurance` comes from `recordReader` of `@mark1russell7/system-stack/schema`. The results and the texts of the faults are the same.
- Updated dependencies [f66a600]
  - @mark1russell7/system-stack@0.1.28

## 0.8.48

### Patch Changes

- 865cfcc: `checkReach`, `checkTofu` and `caseShortfall` read the needs of a stack one time, from `needsIndex`. Before, each part, resource or draw read the needs of all the parts again. The draws of one supply also share the curves of the stop in `caseShortfall` and `caseOutlook`. The results are the same.
- Updated dependencies [865cfcc]
  - @mark1russell7/system-stack@0.1.27

## 0.8.47

### Patch Changes

- f882c89: The range of each package of this repository in `dependencies` is a caret range (`^`), and not one exact version. An app that installs two packages of this repository can then get one copy of a shared package.

## 0.8.46

### Patch Changes

- Updated dependencies [ed95523]
  - @mark1russell7/system-stack@0.1.26

## 0.8.45

### Patch Changes

- 776c58c: The package comes from a build with newer versions of the build tools. Its API does not change.
- 776c58c: The interval of a stop of two or more cuts takes approximately one tenth of the time. Each run of the bootstrap reads the chances of the stop at two times, and it makes no curve of the stop. The new function `chancesWith` of `StopRebuild` gives these chances (`StopChances`). The `independent` interval can change by less than 0.000001. The other intervals do not change.
- Updated dependencies [776c58c]
  - @mark1russell7/system-stack@0.1.25

## 0.8.44

### Patch Changes

- Updated dependencies [8a522ae]
  - @mark1russell7/system-stack@0.1.24
