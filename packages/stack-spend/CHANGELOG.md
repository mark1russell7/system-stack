# @mark1russell7/stack-spend

## 0.5.1

### Patch Changes

- f66a600: `parseSpend` and `parseReads` come from `recordReader` of `@mark1russell7/system-stack/schema`. `firstServices` uses `firstRecords` of the core, and the states of the use have `definedFields` of the core. The results and the texts of the faults are the same.
- Updated dependencies [f66a600]
  - @mark1russell7/system-stack@0.1.28

## 0.5.0

### Minor Changes

- 76b1182: A limit can have a first day in `from`, and it then counts only the use from that day. The limits of one kind are a law over time, and `useStates`, `checkUse`, `useForecasts` and `checkSpend` use the limit in force on `today`. `serviceStates`, `monthTotal` and `spendSpace` have a new option `today`. `SPEND_CODES` has two new codes, `limit-date` and `limit-duplicate`, so a list of all the codes needs them.

## 0.4.6

### Patch Changes

- f882c89: The range of each package of this repository in `dependencies` is a caret range (`^`), and not one exact version. An app that installs two packages of this repository can then get one copy of a shared package.

## 0.4.5

### Patch Changes

- Updated dependencies [ed95523]
  - @mark1russell7/system-stack@0.1.26

## 0.4.4

### Patch Changes

- 776c58c: The package comes from a build with newer versions of the build tools. Its API does not change.
- Updated dependencies [776c58c]
  - @mark1russell7/system-stack@0.1.25

## 0.4.3

### Patch Changes

- Updated dependencies [8a522ae]
  - @mark1russell7/system-stack@0.1.24
