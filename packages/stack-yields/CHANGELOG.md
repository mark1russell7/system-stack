# @mark1russell7/stack-yields

## 0.1.0

### Minor Changes

- 7ef7a19: The package leaves the versions `0.0.x`. A caret range of such a version accepts only that one version, so each release needed an edit in each dependent. From `0.1.0`, the range `^0.1.0` gets each fix. The API does not change: raise the range of the package one time. This release has breaking changes only for the range: `^0.0.x` does not accept it.
