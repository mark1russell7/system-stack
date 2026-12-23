---
"@mark1russell7/stack-feeds": patch
---

The optional peer `@mark1russell7/otel-ts` accepts each version from 0.16.9 to 0.21. Before, it accepted only 0.16, so a program with a later otel-ts got an unmet peer. From 0.20, `reportError` of otel-ts sets `error.type` of the active span to the name of the class. The procedures `stack.host.*` now set their own `error.type` after it, for example `HOST_REFUSED`, and the log record has the same value. PATCH: a wider range of a peer breaks no program.
