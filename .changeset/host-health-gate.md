---
"@mark1russell7/stack-feeds": patch
---

Add the health layer `health/1` of the hosts of a stack: the memory test and the kernel log counts of each host. The gate `admitHost` refuses a copy or work for a host with no proof of good health. The entry `/health-procedures` has the procedures `stack.host.probe`, `stack.host.admit` and `stack.host.healthy`.
