# @mark1russell7/stack-feeds

## 0.1.25

### Patch Changes

- f66a600: `parseFeeds`, `parseFeedReads` and `parseHealth` come from `recordReader` of `@mark1russell7/system-stack/schema`. `firstFeeds` uses `firstRecords` of the core. The results and the texts of the faults are the same.
- Updated dependencies [f66a600]
  - @mark1russell7/system-stack@0.1.28

## 0.1.24

### Patch Changes

- f882c89: The range of each package of this repository in `dependencies` is a caret range (`^`), and not one exact version. An app that installs two packages of this repository can then get one copy of a shared package.

## 0.1.23

### Patch Changes

- Updated dependencies [ed95523]
  - @mark1russell7/system-stack@0.1.26

## 0.1.22

### Patch Changes

- 3716e82: The optional peer `@mark1russell7/otel-ts` accepts each version from 0.16.9 to 0.21. Before, it accepted only 0.16, so a program with a later otel-ts got an unmet peer. From 0.20, `reportError` of otel-ts sets `error.type` of the active span to the name of the class. The procedures `stack.host.*` now set their own `error.type` after it, for example `HOST_REFUSED`, and the log record has the same value. PATCH: a wider range of a peer breaks no program.

## 0.1.21

### Patch Changes

- 776c58c: The package comes from a build with newer versions of the build tools. Its API does not change.
- Updated dependencies [776c58c]
  - @mark1russell7/system-stack@0.1.25

## 0.1.20

### Patch Changes

- c6ff0e9: Add the health layer `health/1` of the hosts of a stack: the memory test and the kernel log counts of each host. The gate `admitHost` refuses a copy or work for a host with no proof of good health. The entry `/health-procedures` has the procedures `stack.host.probe`, `stack.host.admit` and `stack.host.healthy`.

## 0.1.19

### Patch Changes

- Updated dependencies [8a522ae]
  - @mark1russell7/system-stack@0.1.24
