---
"@mark1russell7/system-stack": patch
"@mark1russell7/stack-setup": patch
---

`needsIndex` of system-stack gives one index of the needs for each stack object. `stack-setup` reads it for the order of the profiles, the gate, the check of a vote and the WinGet file. Thus the setup files of all the hosts read the needs of each part one time. The files do not change.
