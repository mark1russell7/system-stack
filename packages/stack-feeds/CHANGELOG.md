# @mark1russell7/stack-feeds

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
