---
"@mark1russell7/stack-setup": minor
---

A `service` step can reload its service after a change of its config: the new field `reloadOn` names the `file` and `download` steps that write the config. A run that stops before the reload does not lose it. The gate has the new code `setup-reload`.

The rule: MINOR before 1.0.0, because `SetupCode` has a new member. A `switch` over each code that has no default does not compile until it knows the member.
