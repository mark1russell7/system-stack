# @mark1russell7/stack-risk

## 0.2.32

### Patch Changes

- f66a600: `parseRisk`, `parseChancesRead` and `parseLabRead` come from `recordReader` of `@mark1russell7/system-stack/schema`. `firstGoals` uses `firstRecords` of the core. The results and the texts of the faults are the same.
- Updated dependencies [f66a600]
  - @mark1russell7/system-stack@0.1.28

## 0.2.31

### Patch Changes

- 865cfcc: The text of the paths of a message in the README and in the doc comment of `deliveryOrder` names no part of one application. The example adds its own function to the sample stack. A test holds the text and the printed order.
- Updated dependencies [865cfcc]
  - @mark1russell7/system-stack@0.1.27

## 0.2.30

### Patch Changes

- f882c89: The range of each package of this repository in `dependencies` is a caret range (`^`), and not one exact version. An app that installs two packages of this repository can then get one copy of a shared package.

## 0.2.29

### Patch Changes

- Updated dependencies [ed95523]
  - @mark1russell7/system-stack@0.1.26

## 0.2.28

### Patch Changes

- 4f5a449: `labCells` gives the lab cells of the goals, `cutChance` gives the chance that a function works again in time after a cut, and `labFaults` holds a read of lab runs against the records. The entry `/schema` has `labReadSchema` and `parseLabRead` for the format `lab-read/1`.

## 0.2.27

### Patch Changes

- 776c58c: The package comes from a build with newer versions of the build tools. Its API does not change.
- Updated dependencies [776c58c]
  - @mark1russell7/system-stack@0.1.25

## 0.2.26

### Patch Changes

- c6ff0e9: A risk layer can have the paths of a message (`paths`), each with its needs, its cost, its capacity, its delay and its time-out. `deliveryOrder` gives the order of the tries: the first path has the largest chance of delivery, and each next path has the largest chance when the paths before it failed. The gate has four new faults for the records of the paths.

## 0.2.25

### Patch Changes

- Updated dependencies [8a522ae]
  - @mark1russell7/system-stack@0.1.24
