---
"@mark1russell7/stack-setup": minor
---

A service step has a state, and its unit is optional. `state` is `running`, `stopped` or `unchanged`. The state `stopped` disables and stops the service on `systemd` and on `procd`. A step with no `unit` operates on a service that is on the host, for example the service of a package. The gate has the new code `setup-service-twice`.

MINOR, a breaking change before 1.0.0: `state` replaces `enable`. Write `state: "unchanged"` in place of `enable: false`, and remove `enable: true`. `ServiceStep.unit` can be `undefined`, so a reader of the field needs a check. A step with no `enable` gives the same script.
