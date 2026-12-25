---
"@mark1russell7/system-stack": patch
"@mark1russell7/stack-tofu": patch
"@mark1russell7/stack-endurance": patch
---

`checkReach`, `checkTofu` and `caseShortfall` read the needs of a stack one time, from `needsIndex`. Before, each part, resource or draw read the needs of all the parts again. The draws of one supply also share the curves of the stop in `caseShortfall` and `caseOutlook`. The results are the same.
